-- Verify the combined profile policy with the same active and disabled roles.
UPDATE public.profiles SET role='admin',is_active=true WHERE id=current_setting('test.admin')::uuid;
UPDATE public.profiles SET role='manager',is_active=true WHERE id=current_setting('test.manager')::uuid;
UPDATE public.profiles SET role='cashier',is_active=true WHERE id=current_setting('test.cashier')::uuid;
UPDATE public.profiles SET role='cashier',is_active=false WHERE id=current_setting('test.disabled')::uuid;
SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=4 FROM public.profiles WHERE id IN
  (current_setting('test.admin')::uuid,current_setting('test.manager')::uuid,
   current_setting('test.cashier')::uuid,current_setting('test.disabled')::uuid)), 'admin reads profiles');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.profiles WHERE id IN
  (current_setting('test.admin')::uuid,current_setting('test.manager')::uuid)), 'manager reads own profile');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.profiles WHERE id IN
  (current_setting('test.admin')::uuid,current_setting('test.cashier')::uuid)), 'cashier reads own profile');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.disabled'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.profiles WHERE id IN
  (current_setting('test.admin')::uuid,current_setting('test.disabled')::uuid)), 'disabled reads own profile only');
SELECT pg_temp.must_deny('UPDATE public.profiles SET is_active=true WHERE id=auth.uid()','profile writes denied');
RESET ROLE;
SELECT pg_temp.login('','anon');
SET LOCAL ROLE anon;
SELECT pg_temp.must_deny('SELECT * FROM public.profiles','anonymous profile access denied');
RESET ROLE;
