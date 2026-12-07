import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {vencimiento,mesPago,planCuotas,calcularSueldo,saldoCuota,csv,entero} from '../finanzas-core.js';
import {instalarFinanzas} from '../finanzas-v1.js';
const deps=createRequire(process.env.FINANZAS_TEST_DEPS || import.meta.url);
const {PGlite}=deps('@electric-sql/pglite');
const {JSDOM}=deps('jsdom');
assert.equal(vencimiento('2028-01-31',1),'2028-02-29');
assert.equal(vencimiento('2027-01-31',1),'2027-02-28');
assert.equal(mesPago('2026-12-31'),'2027-01');
assert.deepEqual(planCuotas(100,3,'2028-01-31').map(x=>x.monto_capital),[34,33,33]);
assert.equal(saldoCuota({monto_total:100,monto_pagado:50}),50);
assert.equal(calcularSueldo({base:800000,bonos:20000,descuentos:5000,minDia:90,minNoche:120,tasaDia:3500,tasaNoche:4200}).total,828650);
assert.match(csv([['=SUM(1)','a"b',-1]]),/"'=SUM\(1\)";"a""b";"-1"/);
assert.throws(()=>entero('2.5'));

const db=new PGlite();
const one='00000000-0000-4000-8000-000000000001',two='00000000-0000-4000-8000-000000000002',
 d='00000000-0000-4000-8000-000000000003',d2='00000000-0000-4000-8000-000000000004';
await db.exec(`
create role anon; create role authenticated;
create schema auth;
grant usage on schema auth to authenticated;
create table auth.users(id uuid primary key);
insert into auth.users values ('${one}'),('${two}');
create function auth.uid() returns uuid language sql as 'select nullif(current_setting(''app.uid'',true),'''')::uuid';
create table tarjetas (id uuid primary key,user_id uuid not null);
create table deudas (id uuid primary key,user_id uuid not null,nombre text not null,acreedor text,tarjeta_id uuid,monto_original bigint,saldo_pendiente bigint,cantidad_cuotas int,observaciones text,estado text default 'vigente');
create table cuotas (id uuid primary key default gen_random_uuid(),user_id uuid not null,deuda_id uuid references deudas(id),numero_cuota integer,monto_capital bigint,monto_interes bigint default 0,otros_cargos bigint default 0,monto_total bigint generated always as (monto_capital+monto_interes+otros_cargos) stored,monto_pagado bigint default 0,fecha_vencimiento date,fecha_pago date);
grant select,insert,update,delete on tarjetas,deudas,cuotas to authenticated;
alter table tarjetas enable row level security; alter table deudas enable row level security; alter table cuotas enable row level security;
create policy own on tarjetas for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy own on deudas for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy own on cuotas for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
`);
await db.exec(readFileSync(new URL('../supabase/migrations/20261207151000_finanzas_v1.sql',import.meta.url),'utf8'));
const q=(sql,args=[])=>db.query(sql,args).then(x=>x.rows);
const use=async u=>{await db.exec('reset role; set role authenticated');await q("select set_config('app.uid',$1,false)",[u]);};
await use(one);
await q("select finanzas_crear_deuda($1,'Prueba','Ejemplo',null,100,3,'2028-01-31',null)",[d]);
const qs=await q('select id,monto_total,fecha_vencimiento::text from cuotas order by numero_cuota');
assert.deepEqual(qs.map(x=>x.fecha_vencimiento),['2028-01-31','2028-02-29','2028-03-31']);
assert.deepEqual(qs.map(x=>Number(x.monto_total)),[34,33,33]);
await q("select finanzas_guardar_cuota($1,10,'2028-02-01','2028-01-31')",[qs[0].id]);
assert.equal(Number((await q('select saldo_pendiente from deudas'))[0].saldo_pendiente),90);
await assert.rejects(q("select finanzas_guardar_cuota($1,40,'2028-02-01','2028-01-31')",[qs[0].id]));
await assert.rejects(q('select finanzas_eliminar_deuda_sin_abonos($1)',[d]));
await q("select finanzas_guardar_cuota($1,34,'2028-02-01','2028-01-31')",[qs[0].id]);
for(const x of qs.slice(1))await q("select finanzas_guardar_cuota($1,33,'2028-03-01',$2)",[x.id,x.fecha_vencimiento]);
assert.equal((await q('select estado from deudas'))[0].estado,'pagada');
await q("select finanzas_crear_deuda($1,'Prueba','Ejemplo',null,50,1,'2028-01-31',null)",[d2]);
await q('select finanzas_eliminar_deuda_sin_abonos($1)',[d2]);
await q("insert into horas_extra(fecha,tipo,minutos) values('2026-12-07','diurna',90)");
await use(two);
assert.deepEqual(await q('select id from horas_extra'),[]);
assert.deepEqual(await q('select id from deudas'),[]);
await assert.rejects(q("select finanzas_guardar_cuota($1,10,'2028-02-01','2028-01-31')",[qs[0].id]));
await assert.rejects(q("insert into horas_extra(user_id,fecha,tipo,minutos) values($1,'2026-12-07','diurna',90)",[one]));
await db.exec('reset role; set role anon');
await assert.rejects(q('select * from horas_extra'));
await assert.rejects(q("select finanzas_crear_deuda($1,'Prueba','Ejemplo',null,100,3,'2028-01-31',null)",[d]));
await db.close();

const dom=new JSDOM(readFileSync(new URL('../index.html',import.meta.url),'utf8'));
for(const k of ['document','Option','FormData'])globalThis[k]=dom.window[k];
const tables={tarjetas:[],deudas:[],cuotas:[],movimientos:[{user_id:one,tipo:'gasto',estado:'proyectado',fecha_vencimiento:'2026-12-21',descripcion:'Servicio',monto:18500}],horas_extra:[],metas_ahorro:[]};
let sesion={id:one}, calls=[];
const dbMock={from(t){
 let mode='read',value={},filters=[];
 const chain={select:()=>chain,eq:(k,v)=>(filters.push(x=>x[k]===v),chain),
 gte:(k,v)=>(filters.push(x=>x[k]>=v),chain),lt:(k,v)=>(filters.push(x=>x[k]<v),chain),
 order:()=>chain,range:async(a,b)=>({data:tables[t].filter(x=>filters.every(f=>f(x))).slice(a,b+1)}),
 insert:o=>(mode='insert',value=o,chain),update:o=>(mode='update',value=o,chain),
 delete:()=>(mode='delete',chain),
 single:async()=>{if(mode==='insert'){const r={id:crypto.randomUUID(),...value};tables[t].push(r);return {data:r};}
 const x=tables[t].find(x=>filters.every(f=>f(x)));return x?{data:Object.assign(x,value)}:{error:true};}};
 return chain;},
 rpc:async(f,p)=>{calls.push([f,p]);if(f==='finanzas_crear_deuda'){
   tables.deudas.push({id:p.p_id,user_id:one,nombre:p.p_nombre,acreedor:p.p_acreedor,monto_original:p.p_total,saldo_pendiente:p.p_total,estado:'vigente'});
   tables.cuotas.push(...planCuotas(p.p_total,p.p_cantidad,p.p_primera).map(x=>({...x,id:crypto.randomUUID(),deuda_id:p.p_id,user_id:one,monto_pagado:0})));
 }else if(f==='finanzas_guardar_cuota'){
   const x=tables.cuotas.find(q=>q.id===p.p_id);
   x.monto_pagado=p.p_pagado;
   tables.deudas[0].saldo_pendiente=tables.cuotas.reduce((a,q)=>a+saldoCuota(q),0);
 } return {data:p.p_id};}
};
const app=instalarFinanzas({supabase:dbMock,sesion:()=>sesion,hoy:()=>'2026-12-07'});
const el=x=>document.getElementById(x);
const button=(root,s)=>[...el(root).querySelectorAll('button')].find(b=>b.textContent===s);
function submit(root,values){
  const f=el(root).querySelector('form');
  for(const [k,v] of Object.entries(values))f.elements.namedItem(k).value=v;
  assert(f.checkValidity(),'form must pass native validation');
  f.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
}
const tick=()=>new Promise(r=>setTimeout(r,15));
await app.abrir('tarjetas');
button('lista-tarjetas','Nueva tarjeta o línea').click();
submit('lista-tarjetas',{nombre:'Comercio demo',entidad:'Demo',tipo:'credito_comercial',total:100000,usado:25000,vence:31});
await tick();
assert.equal(tables.tarjetas[0].user_id,one);
assert.match(el('lista-tarjetas').textContent,/75\.000/);
await app.abrir('deudas');
button('lista-deudas','Nueva deuda').click();
submit('lista-deudas',{nombre:'Compra demo',acreedor:'Demo',total:101,cantidad:2,primera:'2026-12-31'});
await tick();
assert.equal(calls[0][0],'finanzas_crear_deuda');
button('lista-deudas','Registrar pago').click();
submit('lista-deudas',{pago:30,fecha:'2026-12-07'});
await tick();
assert.equal(tables.deudas[0].saldo_pendiente,71);
await app.abrir('calendario');
assert.match(el('calendario-financiero').textContent,/Servicio.*Compra demo/);
await app.abrir('proyecciones');
button('proyecciones-financieras','Registrar horas').click();
submit('proyecciones-financieras',{h:1,m:30});
await tick();
assert.match(el('proyecciones-financieras').textContent,/1 h 30 min/);
submit('proyecciones-financieras',{base:800000,td:3500});
assert.match(el('proyecciones-financieras').textContent,/805\.250/);
await app.abrir('ahorros');
button('metas-ahorro','Nueva meta').click();
submit('metas-ahorro',{nombre:'Meta demo',objetivo:100000,ahorrado:20000});
await tick();
await app.abrir('inicio');
assert.match(el('ahorros-totales').textContent,/20\.000/);
assert.match(el('deuda-total').textContent,/71/);
await app.abrir('reportes');
assert(button('reportes-financieros','Descargar movimientos en CSV'));
sesion=null;app.limpiar();
assert.equal(el('lista-tarjetas').textContent,'');
assert.equal(el('ahorros-totales').textContent,'—');
console.log('PASS: core CLP, SQL migration and RLS, debt/partial payment/calendar, cards, hours, salary, savings and session clearing with fictitious data.');
