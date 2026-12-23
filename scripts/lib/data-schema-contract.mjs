import ts from 'typescript';

const nameOf = node => node?.name?.text ?? '';
const members = node => node && ts.isTypeLiteralNode(node) ? node.members : [];
const field = (node, name) => members(node).find(member => nameOf(member) === name);
const typeText = node => node?.getText().replace(/\s/g, '').replaceAll("'", '"') ?? '';
const fields = node => new Map(members(node).map(member => [nameOf(member), member]));
const variants = node => node && ts.isUnionTypeNode(node) ? node.types.flatMap(variants) : [node];
export const sqlType = type => {
  if (type.endsWith('[]')) return `${sqlType(type.slice(0, -2))}[]`;
  if (['smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision'].includes(type)) return 'number';
  if (type === 'boolean') return 'boolean';
  if (['json', 'jsonb'].includes(type)) return 'Json';
  if (['uuid', 'text', 'character varying', 'character', 'date', 'timestamp with time zone',
    'timestamp without time zone', 'time without time zone'].includes(type)) return 'string';
  if (type === 'void') return 'undefined';
  return `UNSUPPORTED(${type})`;
};
const valueType = node => {
  const parts = variants(node);
  const isNull = part => part && ts.isLiteralTypeNode(part) && part.literal.kind === ts.SyntaxKind.NullKeyword;
  return { nullable: parts.some(isNull),
    base: parts.filter(part => !isNull(part)).map(typeText).sort().join('|') };
};
const sameRelation = (a, b) => a.name === b.name && a.relation === b.relation
  && JSON.stringify(a.columns) === JSON.stringify(b.columns) && JSON.stringify(a.referenced) === JSON.stringify(b.referenced);
const expectedType = (column, mode) => ({
  base: sqlType(column.type),
  nullable: column.nullable && mode !== 'Args' && sqlType(column.type) !== 'Json',
});

export function compareDatabaseTypes(sourceText, catalog) {
  const source = ts.createSourceFile('database.ts', sourceText, ts.ScriptTarget.Latest, true);
  const database = source.statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === 'Database');
  const publicType = database?.members.find(member => nameOf(member) === 'public')?.type;
  if (!publicType) return ['Missing Database.public'];
  const tableTypes = fields(field(publicType, 'Tables')?.type);
  const functionTypes = fields(field(publicType, 'Functions')?.type);
  const errors = (catalog.unsupported ?? []).map(name => `Unsupported public object: ${name}`);
  for (const [name, table] of Object.entries(catalog.tables)) {
    const declared = tableTypes.get(name);
    if (!declared) { errors.push(`Missing table ${name}`); continue; }
    tableTypes.delete(name);
    for (const mode of ['Row', 'Insert', 'Update']) {
      const actual = fields(field(declared.type, mode)?.type);
      for (const column of table.columns) {
        const member = actual.get(column.name);
        if (!member) { errors.push(`${name}.${mode} missing ${column.name}`); continue; }
        actual.delete(column.name);
        if (column.generated && mode !== 'Row') {
          if (!member.questionToken || typeText(member.type) !== 'never') errors.push(`${name}.${mode}.${column.name} must be generated`);
          continue;
        }
        const expected = expectedType(column, mode);
        const value = valueType(member.type);
        if (value.base !== expected.base || value.nullable !== expected.nullable) {
          errors.push(`${name}.${mode}.${column.name} type ${typeText(member.type)} expected ${expected.base}${expected.nullable ? '|null' : ''}`);
        }
        const optional = mode === 'Update' || (mode === 'Insert' && (column.nullable || column.default));
        if (!!member.questionToken !== optional) errors.push(`${name}.${mode}.${column.name} optionality mismatch`);
      }
      for (const extra of actual.keys()) errors.push(`${name}.${mode} extra ${extra}`);
    }
    const rel = field(declared.type, 'Relationships')?.type;
    const declaredRelations = rel && ts.isTupleTypeNode(rel) ? rel.elements.map(element => {
      const get = key => field(element, key)?.initializer?.text ?? field(element, key)?.type;
      const strings = key => {
        const node = field(element, key)?.type;
        return node && ts.isTupleTypeNode(node) ? node.elements.map(item => item.literal?.text) : [];
      };
      return { name: get('foreignKeyName')?.literal?.text ?? '', columns: strings('columns'),
        relation: get('referencedRelation')?.literal?.text ?? '', referenced: strings('referencedColumns') };
    }) : [];
    for (const relation of table.relations) {
      if (!declaredRelations.some(item => sameRelation(item, relation))) {
        errors.push(`${name} missing relationship ${relation.name}`);
      }
    }
    for (const relation of declaredRelations) {
      if (!table.relations.some(item => sameRelation(item, relation))) {
        errors.push(`${name} extra or incorrect relationship ${relation.name}`);
      }
    }
  }
  for (const name of tableTypes.keys()) errors.push(`Extra table ${name}`);
  const byName = Map.groupBy(catalog.functions, item => item.name);
  for (const [name, signatures] of byName) {
    const declared = functionTypes.get(name);
    if (!declared) { errors.push(`Missing function ${name}`); continue; }
    functionTypes.delete(name);
    const args = field(declared.type, 'Args')?.type;
    const forms = variants(args).map(node => fields(node));
    const result = typeText(field(declared.type, 'Returns')?.type);
    const matched = new Set();
    for (const form of forms) {
      const matches = signatures.filter(signature => {
        const expected = new Map(signature.args.map(arg => [arg.name, arg]));
        if ([...form.keys()].some(key => !expected.has(key))) return false;
        return signature.args.every(arg => {
          const member = form.get(arg.name);
          if (!member) return arg.default;
          const base = valueType(member.type).base;
          return base === sqlType(arg.type) && !!member.questionToken === arg.default;
        }) && result === signature.result;
      });
      if (!matches.length) errors.push(`${name} incompatible Args or Returns ${typeText(args)} -> ${result}`);
      for (const match of matches) matched.add(match);
    }
    for (const signature of signatures) {
      if (!matched.has(signature)) errors.push(`${name} missing signature ${JSON.stringify(signature.args)} -> ${signature.result}`);
    }
  }
  for (const name of functionTypes.keys()) errors.push(`Function not callable by authenticated: ${name}`);
  return errors;
}

export const catalogSql = `
SELECT jsonb_build_object(
  'unsupported', (SELECT coalesce(jsonb_agg(object_name ORDER BY object_name), '[]') FROM (
    SELECT c.relname AS object_name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind IN ('v','m','c')
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')
    UNION ALL
    SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      WHERE n.nspname='public' AND t.typtype IN ('e','d')
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_type'::regclass AND d.objid=t.oid AND d.deptype='e')
  ) objects),
  'tables', coalesce((SELECT jsonb_object_agg(c.relname, jsonb_build_object(
    'columns', (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'name', a.attname, 'type', format_type(a.atttypid, null), 'nullable', NOT a.attnotnull,
      'default', a.atthasdef OR a.attidentity <> '' OR a.attgenerated <> '',
      'generated', a.attidentity = 'a' OR a.attgenerated <> '') ORDER BY a.attnum), '[]')
      FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
    'relations', (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'name', k.conname, 'columns', (SELECT jsonb_agg(a.attname ORDER BY x.ord)
        FROM unnest(k.conkey) WITH ORDINALITY x(num,ord) JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=x.num),
      'relation', r.relname, 'referenced', (SELECT jsonb_agg(a.attname ORDER BY x.ord)
        FROM unnest(k.confkey) WITH ORDINALITY x(num,ord) JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum=x.num)
      ) ORDER BY k.conname), '[]') FROM pg_constraint k JOIN pg_class r ON r.oid=k.confrelid
      WHERE k.conrelid=c.oid AND k.contype='f')
    )) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')
  ), '{}'),
  'functions', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'name', p.proname, 'args', (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'name', p.proargnames[x.ord], 'type', format_type(x.typ,null),
      'default', x.ord > p.pronargs - p.pronargdefaults) ORDER BY x.ord), '[]')
      FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY x(typ,ord)),
    'result', CASE WHEN rt.typrelid <> 0 THEN
      'Database["public"]["Tables"]["' || rt.typname || '"]["Row"]'
      ELSE CASE format_type(p.prorettype,null) WHEN 'jsonb' THEN 'Json' WHEN 'json' THEN 'Json'
        WHEN 'boolean' THEN 'boolean' WHEN 'integer' THEN 'number' WHEN 'bigint' THEN 'number'
        WHEN 'numeric' THEN 'number' WHEN 'text' THEN 'string' WHEN 'void' THEN 'undefined'
        ELSE 'UNSUPPORTED(' || format_type(p.prorettype,null) || ')' END END
      || CASE WHEN p.proretset THEN '[]' ELSE '' END
    ) ORDER BY p.proname, p.oid)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_type rt ON rt.oid=p.prorettype
    WHERE n.nspname='public' AND p.prokind='f' AND has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
  ), '[]')
);
`;
