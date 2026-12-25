import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { z } from "https://esm.sh/zod@4.6.7"
import { MIN_PASSWORD_LENGTH } from "../_shared/password-policy.ts"

const supabaseUrl = Deno.env.get("SUPABASE_URL")!
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!

// Restrict CORS to the app's own origin(s) — never "*".
const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") || ""
  // If no origins configured, deny all cross-origin requests.
  const allowOrigin = allowedOrigins.includes(origin) ? origin : ""
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, GET, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
    "Vary": "Origin",
  }
}

// Safe error response — never leaks internal details.
function errorResponse(status: number, message: string, req: Request) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(req) },
  })
}

function jsonResponse(data: unknown, status: number, req: Request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(req) },
  })
}

// Map internal errors to safe HTTP status codes without leaking internals.
function toErrorResponse(err: unknown, req: Request) {
  const raw = err instanceof Error ? err.message : "Unexpected error"
  const message = raw.toLowerCase()
  let status = 400
  if (message.includes("unauthorized")) status = 401
  else if (message.includes("forbidden")) status = 403
  else if (message.includes("not found")) status = 404
  // Generic, non-leaking message for the client.
  const safe = status >= 500 ? "Internal server error" : "Request failed"
  return errorResponse(status, safe, req)
}

const supabase = createClient(supabaseUrl, serviceRoleKey)

const createUserSchema = z.object({
  operationId: z.string().uuid().optional(),
  email: z.string().email(),
  password: z.string().min(MIN_PASSWORD_LENGTH),
  displayName: z.string().min(1),
  role: z.enum(["admin", "manager", "cashier"]),
})

async function recoverCreation(operationId: string, actorId: string) {
  const { data, error } = await supabase.rpc('finalize_admin_created_account', {
    p_operation_id: operationId, p_actor_id: actorId,
  })
  if (error || !data) throw new Error('Could not check account creation')
  return data as { status: 'pending' | 'failed' } | { status: 'complete'; id: string; email: string }
}

const updateUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email().optional(),
  password: z.string().min(MIN_PASSWORD_LENGTH).optional(),
  displayName: z.string().min(1).optional(),
  role: z.enum(["admin", "manager", "cashier"]).optional(),
  isActive: z.boolean().optional(),
})

async function getUserProfile(userId: string) {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .single()
  if (error && error.code !== 'PGRST116') throw new Error('Could not load profile')
  return data
}

async function assertAccountAccess(actorId: string, targetId: string | null = null,
  role: string | null = null, isActive: boolean | null = null) {
  const { data, error } = await supabase.rpc('admin_assert_account_access', {
    p_actor_id: actorId, p_target_id: targetId, p_role: role, p_is_active: isActive,
  })
  if (error?.code === '42501') throw new Error('Forbidden')
  if (error?.code === 'P0002') throw new Error('Profile not found')
  if (error || data !== true) throw new Error('Could not verify access')
}

async function recordFailure(actorId: string, targetId: string, authFields: string[],
  profileFields: string[], stage: string, code: string): Promise<boolean> {
  try {
    const { error } = await supabase.from('admin_user_update_failures').insert({
      actor_id: actorId, target_id: targetId, auth_fields: authFields,
      profile_fields: profileFields, failed_stage: stage, failure_code: code,
    })
    if (!error) return true
  } catch { /* Transport failures also require manual review. */ }
  console.error('Could not record account reconciliation', { actor_id: actorId, target_id: targetId })
  return false
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: { ...corsHeaders(req) } })
  }

  try {
    const authHeader = req.headers.get("Authorization")
    if (!authHeader) throw new Error("Unauthorized")

    const token = authHeader.replace("Bearer ", "")
    const { data: { user: caller }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !caller) throw new Error("Unauthorized")

    const profile = await getUserProfile(caller.id)
    if (!profile || !profile.is_active || profile.role !== "admin") {
      throw new Error("Forbidden: active admin only")
    }

    const url = new URL(req.url)
    const action = url.pathname.split("/").pop()

    if (req.method === 'GET' && action === 'reconciliations') {
      const { data, error } = await supabase.from('admin_user_update_failures')
        .select('id,actor_id,target_id,auth_fields,profile_fields,failed_stage,failure_code,created_at')
        .is('resolved_at', null).order('created_at', { ascending: false }).limit(100)
      if (error) throw new Error('Could not load reconciliations')
      return jsonResponse(data, 200, req)
    }

    if (req.method === 'POST' && action === 'resolve-reconciliation') {
      const parsed = z.object({ id: z.string().uuid() }).safeParse(await req.json())
      if (!parsed.success) throw new Error('Invalid reconciliation')
      const { data, error } = await supabase.rpc('resolve_admin_user_failure', {
        p_actor_id: caller.id, p_id: parsed.data.id,
      })
      if (error?.code === '42501') throw new Error('Forbidden')
      if (error) throw new Error('Could not resolve reconciliation')
      return jsonResponse({ resolved: data === true }, 200, req)
    }

    if (req.method === 'GET' && action === 'users-page') {
      const page = Number(url.searchParams.get('page') ?? '1')
      if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) throw new Error('Invalid page')
      const pageSize = 50
      const { data: users, error: usersError } = await supabase.auth.admin.listUsers({ page, perPage: pageSize })
      if (usersError || !users) throw new Error('Could not load users')
      const ids = users.users.map(user => user.id)
      const profiles = ids.length
        ? await supabase.from('profiles').select('*').in('id', ids)
        : { data: [], error: null }
      if (profiles.error) throw new Error('Could not load profiles')
      const byId = new Map((profiles.data ?? []).map((profile: { id: string }) => [profile.id, profile]))
      return jsonResponse({
        users: users.users.map(user => ({
          id: user.id, email: user.email ?? null, createdAt: user.created_at,
          lastSignIn: user.last_sign_in_at ?? null, profile: byId.get(user.id) ?? null,
        })),
        nextPage: users.users.length === pageSize ? page + 1 : null,
      }, 200, req)
    }

    if (req.method === "GET" && action === "users") {
      const { data: users, error: usersError } = await supabase.auth.admin.listUsers()
      const { data: profiles, error: profilesError } = await supabase.from("profiles").select("*")
      if (usersError || profilesError) throw new Error('Could not load users')

      const profileMap = new Map((profiles || []).map((p: { id: string }) => [p.id, p]))

      const result = (users?.users || []).map((u: {
        id: string;
        email?: string;
        created_at?: string;
        last_sign_in_at?: string;
      }) => ({
        id: u.id,
        email: u.email,
        createdAt: u.created_at,
        lastSignIn: u.last_sign_in_at,
        profile: profileMap.get(u.id) || null,
      }))

      return jsonResponse(result, 200, req)
    }

    if (req.method === 'POST' && action === 'recover-create-user') {
      const parsed = z.object({ operationId: z.string().uuid() }).safeParse(await req.json())
      if (!parsed.success) throw new Error('Invalid operation')
      await assertAccountAccess(caller.id)
      return jsonResponse(await recoverCreation(parsed.data.operationId, caller.id), 200, req)
    }

    if (req.method === "POST" && action === "create-user") {
      const body = await req.json()
      const parsed = createUserSchema.safeParse(body)
      if (!parsed.success) throw new Error(parsed.error.issues[0].message)

      const { email, password, displayName, role, operationId } = parsed.data

      await assertAccountAccess(caller.id)
      if (operationId) {
        const { data: inserted, error: reserveError } = await supabase.from('admin_account_creations')
          .upsert({ operation_id: operationId, actor_id: caller.id, email: email.toLowerCase(),
            display_name: displayName, role }, { onConflict: 'operation_id', ignoreDuplicates: true }).select('operation_id')
        if (reserveError) throw new Error('Could not reserve account creation')
        if (!inserted?.length) {
          const { data: entry, error } = await supabase.from('admin_account_creations').select('*')
            .eq('operation_id', operationId).eq('actor_id', caller.id).maybeSingle()
          if (error || !entry || entry.email !== email.toLowerCase() ||
            entry.display_name !== displayName || entry.role !== role) throw new Error('Operation conflict')
          const result = await recoverCreation(operationId, caller.id)
          if (result.status === 'complete') return jsonResponse({ id: result.id, email: result.email }, 200, req)
          if (result.status === 'failed') return errorResponse(409, 'Account creation was rejected', req)
          return errorResponse(503, 'Account creation is awaiting reconciliation', req)
        }
        const { error: createError } = await supabase.auth.admin.createUser({
          email, password, email_confirm: true,
          app_metadata: { admin_creation_operation_id: operationId },
          user_metadata: { display_name: displayName },
        })
        if (createError) {
          if (createError.status && createError.status >= 400 && createError.status < 500) {
            await supabase.from('admin_account_creations').update({ state: 'failed' }).eq('operation_id', operationId)
            return errorResponse(409, 'Account creation was rejected', req)
          }
          return errorResponse(503, 'Account creation is awaiting reconciliation', req)
        }
        const result = await recoverCreation(operationId, caller.id)
        if (result.status !== 'complete') return errorResponse(503, 'Account creation is awaiting reconciliation', req)
        return jsonResponse({ id: result.id, email: result.email }, 201, req)
      }
      const { data: authData, error: createError } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: displayName },
      })

      if (createError) throw new Error(createError.message)

      // Signup metadata is untrusted. Only this active-admin endpoint may
      // activate the default disabled cashier profile and assign its role.
      if (!authData?.user) throw new Error('Could not create account')
      let profileFailed = false
      let profileOutcomeUnknown = false
      try {
        const { error } = await supabase.rpc('admin_update_profile', {
          p_actor_id: caller.id, p_user_id: authData.user.id,
          p_display_name: displayName, p_role: role, p_is_active: true,
        })
        profileFailed = Boolean(error)
        profileOutcomeUnknown = Boolean(error && !/^[0-9A-Z]{5}$/.test(error.code ?? ''))
      } catch { profileFailed = true; profileOutcomeUnknown = true }
      if (profileFailed) {
        if (profileOutcomeUnknown) {
          const recorded = await recordFailure(caller.id, authData.user.id, ['email','password'],
            ['display_name','role','is_active'], 'create_profile_cleanup', 'profile_outcome_unknown')
          return jsonResponse({
            error: `Account setup could not be confirmed. Review account ${authData.user.id} before retrying.`,
            partial_update: { auth_updated: true, profile_updated: false, audit_recorded: recorded },
          }, 409, req)
        }
        let cleanupFailed = false
        try {
          const { error } = await supabase.auth.admin.deleteUser(authData.user.id)
          cleanupFailed = Boolean(error)
        } catch { cleanupFailed = true }
        if (cleanupFailed) {
          const recorded = await recordFailure(caller.id, authData.user.id, ['email','password'],
            ['display_name','role','is_active'], 'create_profile_cleanup', 'cleanup_failed')
          return jsonResponse({
            error: `Account setup and cleanup failed. Review account ${authData.user.id} before retrying.`,
            partial_update: { auth_updated: true, profile_updated: false, audit_recorded: recorded },
          }, 409, req)
        }
        throw new Error('Could not provision store profile; account was removed')
      }

      return jsonResponse({ id: authData.user.id, email: authData.user.email }, 201, req)
    }

    if (req.method === "PATCH" && action === "update-user") {
      const body = await req.json()
      const parsed = updateUserSchema.safeParse(body)
      if (!parsed.success) throw new Error(parsed.error.issues[0].message)

      const { id, email, password, displayName, role, isActive } = parsed.data

      await assertAccountAccess(caller.id, id, role ?? null, isActive ?? null)

      // Prevent admin from modifying themselves (self-lockout protection).
      if (id === caller.id) {
        if (isActive === false) {
          throw new Error("Forbidden: cannot disable yourself")
        }
        if (role && role !== "admin") {
          throw new Error("Forbidden: cannot change your own role")
        }
      }

      // Prevent disabling or downgrading another admin.
      if (id !== caller.id) {
        const targetProfile = await getUserProfile(id)
        if (targetProfile?.role === "admin") {
          if (isActive === false) {
            throw new Error("Forbidden: cannot disable another admin")
          }
          if (role && role !== "admin") {
            throw new Error("Forbidden: cannot downgrade another admin")
          }
        }
      }

      type AuthUpdate = { email?: string; password?: string }

      const authUpdates: AuthUpdate = {}
      if (email) authUpdates.email = email
      if (password) authUpdates.password = password
      let authUpdated = false
      if (Object.keys(authUpdates).length > 0) {
        let outcomeUnknown = false
        let rejected = false
        try {
          const { error } = await supabase.auth.admin.updateUserById(id, authUpdates)
          if (error) {
            outcomeUnknown = !error.status || error.status >= 500
            rejected = !outcomeUnknown
          }
        } catch { outcomeUnknown = true }
        if (outcomeUnknown) {
          const profileFields = [
            ...(displayName !== undefined ? ['display_name'] : []),
            ...(role !== undefined ? ['role'] : []),
            ...(isActive !== undefined ? ['is_active'] : []),
          ]
          const recorded = await recordFailure(caller.id, id, Object.keys(authUpdates), profileFields,
            'auth_update_unknown', 'auth_outcome_unknown')
          return jsonResponse({
            error: 'Authentication update could not be confirmed. Review the account before retrying.',
            partial_update: { auth_updated: false, auth_outcome_unknown: true, profile_updated: false, audit_recorded: recorded },
          }, 409, req)
        }
        if (rejected) throw new Error('Authentication update rejected')
        authUpdated = true
      }

      const profileFields = [
        ...(displayName !== undefined ? ['display_name'] : []),
        ...(role !== undefined ? ['role'] : []),
        ...(isActive !== undefined ? ['is_active'] : []),
      ]
      if (authUpdated) {
        try {
          await assertAccountAccess(caller.id, id, role ?? null, isActive ?? null)
        } catch {
          const recorded = await recordFailure(caller.id, id, Object.keys(authUpdates), profileFields,
            'auth_authorization_recheck', 'authorization_changed')
          return jsonResponse({
            error: 'Authentication updated, but access could not be verified. Review the account before retrying.',
            partial_update: { auth_updated: true, profile_updated: false, audit_recorded: recorded },
          }, 409, req)
        }
      }
      if (profileFields.length > 0) {
        let profileError: { code?: string } | null = null
        try {
          const result = await supabase.rpc('admin_update_profile', {
            p_actor_id: caller.id, p_user_id: id, p_display_name: displayName ?? null,
            p_role: role ?? null, p_is_active: isActive ?? null,
          })
          profileError = result.error
        } catch { profileError = {} }
        if (profileError) {
          if (authUpdated) {
            const failureCode = profileError.code && /^[0-9A-Z]{5}$/.test(profileError.code)
              ? profileError.code
              : 'profile_update_failed'
            const recorded = await recordFailure(caller.id, id, Object.keys(authUpdates), profileFields,
              'profile_update', failureCode)
            return jsonResponse({
              error: 'Authentication updated, but profile update failed. Refresh users before retrying.',
              partial_update: {
                auth_updated: true,
                profile_updated: false,
                audit_recorded: recorded,
              },
            }, 409, req)
          }
          throw new Error('Could not update user profile')
        }
      }

      return jsonResponse({ success: true, auth_updated: authUpdated, profile_updated: profileFields.length > 0 }, 200, req)
    }

    throw new Error("Not found")
  } catch (err) {
    return toErrorResponse(err, req)
  }
})
