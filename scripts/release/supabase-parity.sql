select jsonb_build_object(
  'columns', (select coalesce(jsonb_agg(jsonb_build_object(
    'schema', table_schema, 'table', table_name, 'column', column_name,
    'ordinal', ordinal_position, 'type', data_type, 'nullable', is_nullable,
    'default', column_default
  ) order by table_schema, table_name, ordinal_position), '[]'::jsonb)
  from information_schema.columns where table_schema in ('public','private')),
  'tables', (select coalesce(jsonb_agg(jsonb_build_object(
    'schema', schemaname, 'table', tablename, 'rls', rowsecurity
  ) order by schemaname, tablename), '[]'::jsonb)
  from pg_tables t join pg_class c on c.relname=t.tablename
  join pg_namespace n on n.oid=c.relnamespace and n.nspname=t.schemaname
  where schemaname in ('public','private')),
  'policies', (select coalesce(jsonb_agg(jsonb_build_object(
    'schema', schemaname, 'table', tablename, 'name', policyname,
    'command', cmd, 'roles', roles, 'using', qual, 'check', with_check
  ) order by schemaname, tablename, policyname), '[]'::jsonb)
  from pg_policies where schemaname in ('public','private')),
  'event_triggers', (select coalesce(jsonb_agg(jsonb_build_object(
    'name', evtname, 'event', evtevent, 'enabled', evtenabled,
    'owner', pg_get_userbyid(evtowner), 'function', evtfoid::regprocedure::text
  ) order by evtname), '[]'::jsonb) from pg_event_trigger),
  'functions', (select coalesce(jsonb_agg(jsonb_build_object(
    'schema', n.nspname, 'name', p.proname,
    'args', pg_get_function_identity_arguments(p.oid),
    'owner', pg_get_userbyid(p.proowner),
    'security_definer', p.prosecdef,
    'language', l.lanname,
    'volatility', p.provolatile,
    'config', coalesce(array_to_string(p.proconfig, ','), '<none>'),
    'acl', coalesce((
      select jsonb_agg(jsonb_build_object(
        'grantee', coalesce(r.rolname, 'PUBLIC'),
        'grantor', g.rolname,
        'privilege', x.privilege_type,
        'grantable', x.is_grantable
      ) order by coalesce(r.rolname, 'PUBLIC'), x.privilege_type, g.rolname)
      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
      left join pg_roles r on r.oid=x.grantee
      left join pg_roles g on g.oid=x.grantor
    ), '[]'::jsonb),
    'definition_hash', md5(pg_get_functiondef(p.oid))
  ) order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)), '[]'::jsonb)
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  join pg_language l on l.oid=p.prolang
  where n.nspname in ('public','private')),
  'triggers', (select coalesce(jsonb_agg(jsonb_build_object(
    'schema', n.nspname, 'table', c.relname, 'name', t.tgname,
    'definition', pg_get_triggerdef(t.oid)
  ) order by n.nspname, c.relname, t.tgname), '[]'::jsonb)
  from pg_trigger t join pg_class c on c.oid=t.tgrelid
  join pg_namespace n on n.oid=c.relnamespace
  where not t.tgisinternal and n.nspname in ('public','private')),
  'grants', (select coalesce(jsonb_agg(jsonb_build_object(
    'schema', table_schema, 'table', table_name, 'grantee', grantee,
    'privilege', privilege_type
  ) order by table_schema, table_name, grantee, privilege_type), '[]'::jsonb)
  from information_schema.role_table_grants
  where table_schema in ('public','private') and grantee in ('anon','authenticated','service_role')),
  'migrations', (select coalesce(jsonb_agg(jsonb_build_object('version',version,'name',name)
    order by version), '[]'::jsonb) from supabase_migrations.schema_migrations)
)::text as snapshot;
