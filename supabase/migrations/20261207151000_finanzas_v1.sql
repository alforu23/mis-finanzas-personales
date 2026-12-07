create table public.horas_extra (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    fecha date not null,
    tipo text not null check (tipo in ('diurna','nocturna')),
    minutos integer not null check (minutos between 1 and 1440),
    detalle text not null default '' check (char_length(detalle) <= 250),
    creado_en timestamptz not null default now()
);
create index horas_extra_usuario_fecha_idx on public.horas_extra (user_id, fecha desc, id);
alter table public.horas_extra enable row level security;
revoke all on public.horas_extra from public, anon, authenticated;
grant select, insert, update, delete on public.horas_extra to authenticated;
create policy horas_extra_propietario on public.horas_extra for all to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create function public.finanzas_crear_deuda(
    p_id uuid, p_nombre text, p_acreedor text, p_tarjeta uuid,
    p_total bigint, p_cantidad integer, p_primera date, p_nota text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare u uuid := auth.uid();
begin
    if u is null then raise exception 'Sesión requerida'; end if;
    if p_id is null or nullif(trim(p_nombre),'') is null or nullif(trim(p_acreedor),'') is null
      or char_length(p_nombre)>100 or char_length(p_acreedor)>100 or char_length(p_nota)>250
      or p_total is null or p_cantidad is null or p_primera is null
      or p_cantidad not between 1 and 120 or p_total not between p_cantidad and 999999999999
    then raise exception 'Datos de deuda inválidos'; end if;
    if p_tarjeta is not null and not exists(select 1 from public.tarjetas where user_id=u and id=p_tarjeta)
    then raise exception 'Tarjeta no disponible'; end if;
    insert into public.deudas(id,user_id,nombre,acreedor,tarjeta_id,monto_original,saldo_pendiente,cantidad_cuotas,observaciones)
      values(p_id,u,trim(p_nombre),trim(p_acreedor),p_tarjeta,p_total,p_total,p_cantidad,p_nota);
    insert into public.cuotas(user_id,deuda_id,numero_cuota,monto_capital,fecha_vencimiento)
      select u,p_id,i,p_total / p_cantidad + case when i <= mod(p_total,p_cantidad::bigint) then 1 else 0 end,
             (p_primera + pg_catalog.make_interval(months => i-1))::date
      from pg_catalog.generate_series(1,p_cantidad) as s(i);
    return p_id;
end;
$$;

create function public.finanzas_guardar_cuota(
    p_id uuid, p_pagado bigint, p_fecha_pago date, p_vencimiento date
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
    u uuid := auth.uid(); d uuid; saldo bigint;
begin
    if u is null then raise exception 'Sesión requerida'; end if;
    select deuda_id into d from public.cuotas where id=p_id and user_id=u;
    if d is null then raise exception 'Cuota no disponible'; end if;
    perform id from public.deudas where id=d and user_id=u for update;
    if not found then raise exception 'Deuda no disponible'; end if;
    if p_pagado is null or p_pagado<0 or p_vencimiento is null or (p_pagado>0 and p_fecha_pago is null)
    then raise exception 'Datos de pago inválidos'; end if;
    update public.cuotas set monto_pagado=p_pagado, fecha_pago=case when p_pagado=0 then null else p_fecha_pago end,
        fecha_vencimiento=p_vencimiento where id=p_id and user_id=u and monto_total>=p_pagado;
    if not found then raise exception 'El pago excede el valor de la cuota'; end if;
    select coalesce(sum(monto_total-monto_pagado),0) into saldo from public.cuotas where deuda_id=d and user_id=u;
    update public.deudas set saldo_pendiente=saldo,
       estado=case when saldo=0 then 'pagada' when estado='renegociada' then estado else 'vigente' end
       where id=d and user_id=u;
    return p_id;
end;
$$;

revoke all on function public.finanzas_crear_deuda(uuid,text,text,uuid,bigint,integer,date,text) from public,anon;
revoke all on function public.finanzas_guardar_cuota(uuid,bigint,date,date) from public,anon;
grant execute on function public.finanzas_crear_deuda(uuid,text,text,uuid,bigint,integer,date,text) to authenticated;
grant execute on function public.finanzas_guardar_cuota(uuid,bigint,date,date) to authenticated;

create function public.finanzas_eliminar_deuda_sin_abonos(p_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare u uuid := auth.uid();
begin
    if u is null then raise exception 'Sesión requerida'; end if;
    perform id from public.deudas where id=p_id and user_id=u for update;
    if not found then raise exception 'Deuda no disponible'; end if;
    if exists(select 1 from public.cuotas where deuda_id=p_id and user_id=u and monto_pagado>0)
    then raise exception 'La deuda tiene abonos registrados'; end if;
    delete from public.cuotas where deuda_id=p_id and user_id=u;
    delete from public.deudas where id=p_id and user_id=u;
    return p_id;
end;
$$;
revoke all on function public.finanzas_eliminar_deuda_sin_abonos(uuid) from public,anon;
grant execute on function public.finanzas_eliminar_deuda_sin_abonos(uuid) to authenticated;
