import {MONEDA, MAX, entero, vencimiento, mesPago, totalCuota, saldoCuota, calcularSueldo, csv} from './finanzas-core.js?v=1.0.0';

const $ = id => document.getElementById(id);
const n = (tag,text,cls) => {
  const el=document.createElement(tag);
  if(text!=null)el.textContent=String(text);
  if(cls)el.className=cls;
  return el;
};
const clp=v=>MONEDA.format(Number(v));
const fecha=v=>v?.split('-').reverse().join('/')||'Sin fecha';
const suma=(rows,f)=>rows.reduce((a,x)=>a+Number(f(x)||0),0);
const gasto=x=>x.tipo==='gasto'&&x.estado==='proyectado'&&x.fecha_vencimiento;
const TIPOS={credito_bancaria:'Tarjeta bancaria',credito_comercial:'Tarjeta comercial',linea_credito:'Línea de crédito'};
const claseHora=v=>v==='diurna'?'Diurna':'Nocturna, fin de semana o festivo';
const validacionTexto=v=>{const s=v.trim();if(!s)throw Error('Completa los campos obligatorios.');return s;};

export function instalarFinanzas({supabase, sesion, hoy}) {
  const deps={inicio:['deudas','metas_ahorro'],tarjetas:['tarjetas'],deudas:['deudas','cuotas','tarjetas'],
    calendario:['cuotas','deudas','tarjetas','movimientos'],proyecciones:['horas_extra'],
    ahorros:['metas_ahorro'],reportes:[]};
  const hosts={tarjetas:'lista-tarjetas',deudas:'lista-deudas',calendario:'calendario-financiero',
    proyecciones:'proyecciones-financieras',ahorros:'metas-ahorro',reportes:'reportes-financieros'};
  const campos={
    tarjetas:'id,nombre,entidad,tipo,cupo_total,cupo_utilizado,dia_facturacion,dia_vencimiento,activa,observaciones',
    deudas:'id,tarjeta_id,nombre,acreedor,monto_original,saldo_pendiente,cantidad_cuotas,estado,observaciones',
    cuotas:'id,deuda_id,numero_cuota,monto_capital,monto_interes,otros_cargos,monto_total,monto_pagado,fecha_vencimiento,fecha_pago',
    horas_extra:'id,fecha,tipo,minutos,detalle',
    metas_ahorro:'id,nombre,monto_objetivo,monto_acumulado,fecha_objetivo,estado,observaciones',
    movimientos:'id,tipo,descripcion,monto,fecha,estado,fecha_vencimiento,observaciones,cuenta_id,categoria_id',
    cuentas:'id,nombre,entidad,tipo,saldo_inicial,fecha_saldo_inicial,activa',
    categorias:'id,nombre,tipo'
  };
  let data={},vista='',revision=0,mes='',flash='';
  const uid=()=>sesion()?.id;
  const valido=(u,r)=>u===uid()&&r===revision;
  const list=k=>data[k]||[];
  function boton(texto,fn,cls='mf-btn'){
    const b=n('button',texto,cls);
    b.type='button';
    b.addEventListener('click',fn);
    return b;
  }
  const panel=(titulo,...rest)=>{
    const a=n('section',null,'panel mf-panel');
    if(titulo)a.append(n('h3',titulo));
    a.append(...rest);
    return a;
  };
  function input(k,t,label,opts={}){
    const l=n('label',label,'form-field');
    const i=n(opts.options?'select':'input');
    i.name=k;
    if(opts.options){
      for(const [value,text] of opts.options)i.add(new Option(text,value));
    }else i.type=t;
    for(const a of ['min','max','step','maxLength','placeholder'])if(opts[a]!=null)i[a]=opts[a];
    if(opts.required)i.required=true;
    if(opts.value!=null)i.value=opts.value;
    l.append(i);
    return l;
  }
  const tx=(k,l,v='',required=true)=>input(k,'text',l,{value:v,required,maxLength: k==='nota'?250:100});
  const num=(k,l,v='',min=0,max=MAX,required=true)=>input(k,'number',l,{value:v,min,max,step:1,required});
  const date=(k,l,v='',required=true)=>input(k,'date',l,{value:v,required,min:'1900-01-01',max:'2199-12-31'});
  const sel=(k,l,v,options)=>input(k,'',l,{value:v,options});
  function form(donde,titulo,fields,save){
    const f=n('form');
    const grid=n('div',null,'form-grid');
    const acciones=n('div',null,'form-actions mf-actions');
    const info=n('p','','mf-status');info.setAttribute('role','status');
    const go=n('button','Guardar','mf-btn');go.type='submit';
    const caja=panel(titulo,f);
    grid.append(...fields);
    acciones.append(go,boton('Cancelar',()=>caja.remove()));
    f.append(grid,acciones,info);
    donde.replaceChildren(caja);
    f.addEventListener('submit',async e=>{
      e.preventDefault();
      const u=uid(),r=revision;
      if(!u||go.disabled)return;
      go.disabled=true;
      info.textContent='Guardando…';
      try{
        await save(new FormData(f),u);
        if(valido(u,r)){
          caja.remove();
          await abrir(vista,'Guardado.');
        }
      }catch(err){
        if(valido(u,r))info.textContent=err instanceof Error?err.message:'No se pudo guardar. Revisa los datos y vuelve a intentar.';
      }finally{go.disabled=false;}
    });
    grid.querySelector('input,select')?.focus();
  }
  function exigir({data,error},msg='No se pudo guardar. Inténtalo de nuevo.'){
    if(error||data==null)throw Error(msg);
    return data;
  }
  async function guardar(tabla,row,id,u){
    const t=supabase.from(tabla);
    const query=id?t.update(row).eq('id',id).eq('user_id',u):t.insert({...row,user_id:u});
    exigir(await query.select('id').single());
  }
  async function leer(tabla,u,op={}){
    const out=[];
    const limit=300;
    for(let desde=0;;desde+=limit){
      let q=supabase.from(tabla).select(campos[tabla]).eq('user_id',u);
      if(tabla==='movimientos'&&op.mes){
        const f=op.mes+'-01';
        q=q.eq('tipo','gasto').eq('estado','proyectado').gte('fecha_vencimiento',f).lt('fecha_vencimiento',vencimiento(f,1));
      }
      if(tabla==='horas_extra'&&op.mes){
        const f=op.mes+'-01';
        q=q.gte('fecha',f).lt('fecha',vencimiento(f,1));
      }
      const rows=exigir(await q.order('id').range(desde,desde+limit-1),'No se pudo cargar esta información.');
      if(uid()!==u)throw Error('La sesión cambió.');
      out.push(...rows);
      if(rows.length<limit)return out;
    }
  }
  function selector(root){
    const label=input('mes','month','Mes a consultar',{value:mes,required:true,min:'1900-01',max:'2199-12'});
    label.classList.add('mf-month');
    label.querySelector('input').addEventListener('change',e=>{
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value))return;
      if(e.target.value<'1900-01'||e.target.value>'2199-12')return;
      mes=e.target.value;void abrir(vista);
    });
    root.append(label);
  }
  function tarjetas(root){
    root.append(n('p','Ingresa solo nombres y montos. El cupo utilizado se actualiza según tu estado de cuenta, no suma automáticamente las deudas vinculadas.','muted'));
    const editor=n('div');
    const edit=(t={})=>form(editor,t.id?'Editar tarjeta':'Nueva tarjeta o línea',[
      tx('nombre','Nombre',t.nombre),tx('entidad','Banco o comercio',t.entidad),
      sel('tipo','Tipo',t.tipo,Object.entries(TIPOS)),
      num('total','Cupo total (CLP)',t.cupo_total??0),num('usado','Cupo utilizado (CLP)',t.cupo_utilizado??0),
      num('fact','Día de facturación (opcional)',t.dia_facturacion??'',1,31,false),
      num('vence','Día de vencimiento (opcional)',t.dia_vencimiento??'',1,31,false),
      sel('activa','Estado',String(t.activa!==false),[['true','Activa'],['false','Archivada']]),
      tx('nota','Nota (opcional)',t.observaciones??'',false)
    ],async(f,u)=>guardar('tarjetas',{
      nombre:validacionTexto(f.get('nombre')),entidad:validacionTexto(f.get('entidad')),tipo:f.get('tipo'),
      cupo_total:entero(f.get('total')),cupo_utilizado:entero(f.get('usado')),
      dia_facturacion:f.get('fact')?entero(f.get('fact'),1,31):null,
      dia_vencimiento:f.get('vence')?entero(f.get('vence'),1,31):null,
      activa:f.get('activa')==='true',observaciones:f.get('nota').trim()||null
    },t.id,u));
    root.append(boton('Nueva tarjeta o línea',()=>edit()),editor);
    if(!list('tarjetas').length)root.append(n('p','Todavía no hay tarjetas registradas.'));
    for(const t of [...list('tarjetas')].sort((a,b)=>Number(b.activa)-Number(a.activa)||a.nombre.localeCompare(b.nombre))){
      root.append(panel(t.nombre,n('p',[t.entidad,TIPOS[t.tipo],t.activa?'Activa':'Archivada'].join(' · ')),
        n('p',`Disponible: ${clp(Number(t.cupo_total)-Number(t.cupo_utilizado))} · Usado: ${clp(t.cupo_utilizado)} de ${clp(t.cupo_total)}`),
        n('p',`Facturación: ${t.dia_facturacion??'—'} · Vencimiento: ${t.dia_vencimiento??'—'}`),
        boton('Editar',()=>edit(t))));
    }
  }
  function deudas(root){
    const editor=n('div');
    const total=suma(list('deudas'),x=>x.saldo_pendiente);
    root.append(n('p',`Saldo pendiente en deudas: ${clp(total)}`,'mf-kpi'),
      n('p','Anota el total pactado, con intereses incluidos si corresponde. Los pagos de cuotas no duplican ni crean gastos en Movimientos.','muted'));
    function editar(d={}){
      const opciones=[['','Sin tarjeta vinculada'],...list('tarjetas').map(t=>[t.id,t.nombre+(t.activa?'':' (archivada)')])];
      const id=d.id||crypto.randomUUID();
      form(editor,d.id?'Editar datos de la deuda':'Nueva deuda',[
        tx('nombre','Nombre',d.nombre),tx('acreedor','Acreedor',d.acreedor),sel('tarjeta','Tarjeta asociada',d.tarjeta_id??'',opciones),
        ...(!d.id?[num('total','Total pactado (CLP)','',1),num('cantidad','Número de cuotas',1,1,120),date('primera','Primer vencimiento',hoy())]:[]),
        tx('nota','Nota (opcional)',d.observaciones??'',false)
      ],async(f,u)=>{
        const nombre=validacionTexto(f.get('nombre')),acreedor=validacionTexto(f.get('acreedor')),tarjeta=f.get('tarjeta')||null,nota=f.get('nota').trim()||null;
        if(d.id)return guardar('deudas',{nombre,acreedor,tarjeta_id:tarjeta,observaciones:nota},d.id,u);
        const cantidad=entero(f.get('cantidad'),1,120), total=entero(f.get('total'),cantidad);
        exigir(await supabase.rpc('finanzas_crear_deuda',{p_id:id,p_nombre:nombre,p_acreedor:acreedor,p_tarjeta:tarjeta,p_total:total,p_cantidad:cantidad,p_primera:f.get('primera'),p_nota:nota}),'No se pudo crear la deuda. Si ya aparece en la lista, no la registres otra vez.');
      });
    }
    function editarCuota(q,donde){
      form(donde,`Registrar pago o corregir cuota ${q.numero_cuota}`,[
        num('pago','Total abonado a esta cuota (CLP)',q.monto_pagado,0,totalCuota(q)),
        date('fecha','Fecha del último pago',q.fecha_pago??hoy(),false),
        date('vencimiento','Fecha de vencimiento',q.fecha_vencimiento)
      ],async f=>{
        const pagado=entero(f.get('pago'),0,totalCuota(q));
        if(pagado&&!f.get('fecha'))throw Error('Indica la fecha del pago.');
        exigir(await supabase.rpc('finanzas_guardar_cuota',{p_id:q.id,p_pagado:pagado,p_fecha_pago:f.get('fecha')||null,p_vencimiento:f.get('vencimiento')}),'No se pudo guardar la cuota. Revisa el importe y las fechas.');
      });
    }
    root.append(boton('Nueva deuda',()=>editar()),editor);
    if(!list('deudas').length)root.append(n('p','Todavía no hay deudas registradas.'));
    for(const d of [...list('deudas')].sort((a,b)=>Number(b.saldo_pendiente)-Number(a.saldo_pendiente))){
      const tabla=n('div',null,'mf-list');
      const editorCuota=n('div');
      const qs=list('cuotas').filter(q=>q.deuda_id===d.id).sort((a,b)=>a.numero_cuota-b.numero_cuota);
      for(const q of qs){
        const saldo=saldoCuota(q);
        const fila=n('div',null,'mf-row');
        fila.append(n('span',`Cuota ${q.numero_cuota} · ${fecha(q.fecha_vencimiento)} · ${saldo?clp(saldo)+' pendiente':'Pagada'} de ${clp(totalCuota(q))}`),
          boton(saldo?'Registrar pago':'Corregir pago',()=>editarCuota(q,editorCuota)));
        tabla.append(fila);
      }
      if(!qs.length)tabla.append(n('p','No hay cuotas en este registro.'));
      const detalle=n('details');detalle.append(n('summary',`Ver cuotas (${qs.length})`),editorCuota,tabla);
      const a=panel(d.nombre,n('p',`${d.acreedor} · ${clp(d.saldo_pendiente)} pendiente de ${clp(d.monto_original)}`),boton('Editar datos',()=>editar(d)));
      if(qs.every(q=>Number(q.monto_pagado)===0))a.append(boton('Eliminar deuda',async e=>{
        const u=uid(),r=revision,b=e.currentTarget;
        if(!u||!confirm('¿Eliminar esta deuda y sus cuotas sin abonos? No se tocarán los movimientos.'))return;
        b.disabled=true;
        try{
          exigir(await supabase.rpc('finanzas_eliminar_deuda_sin_abonos',{p_id:d.id}),'No se pudo eliminar la deuda.');
          if(valido(u,r))await abrir('deudas','Deuda eliminada.');
        }catch{if(valido(u,r))alert('No se pudo eliminar. Verifica que ninguna cuota tenga abonos.');}
        finally{b.disabled=false;}
      }));
      a.append(detalle);root.append(a);
    }
  }
  function calendario(root){
    selector(root);
    const rows=[];
    for(const q of list('cuotas'))if(q.fecha_vencimiento.startsWith(mes)&&saldoCuota(q)>0){
      const d=list('deudas').find(x=>x.id===q.deuda_id);
      if(d)rows.push([q.fecha_vencimiento,`${d.nombre}, cuota ${q.numero_cuota}`,clp(saldoCuota(q)),'Cuota']);
    }
    for(const m of list('movimientos').filter(gasto))
      rows.push([m.fecha_vencimiento,m.descripcion,clp(m.monto),'Gasto pendiente']);
    for(const t of list('tarjetas'))if(t.activa&&t.dia_vencimiento)
      rows.push([vencimiento(mes+'-'+String(t.dia_vencimiento).padStart(2,'0')),t.nombre,'Consulta el estado de cuenta','Recordatorio']);
    rows.sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]));
    root.append(n('p','Las cuotas, movimientos y avisos de tarjeta se muestran por separado para no duplicar montos.','muted'));
    if(!rows.length)root.append(n('p','No hay vencimientos registrados para este mes.'));
    for(const [dia,titulo,monto,tipo] of rows)
      root.append(panel(titulo,n('p',`${fecha(dia)} · ${tipo} · ${monto}${dia<hoy()&&tipo!=='Recordatorio'?' · Vencido':''}`)));
  }
  function ahorros(root){
    const editor=n('div');
    const editar=(m={})=>form(editor,m.id?'Editar meta':'Nueva meta de ahorro',[
      tx('nombre','Nombre de la meta',m.nombre),num('objetivo','Monto objetivo (CLP)',m.monto_objetivo??'',1),
      num('ahorrado','Monto acumulado (CLP)',m.monto_acumulado??0),
      date('fecha','Fecha objetivo (opcional)',m.fecha_objetivo??'',false),
      sel('estado','Estado',m.estado,[['activa','Activa'],['pausada','Pausada'],['completada','Completada']]),
      tx('nota','Nota (opcional)',m.observaciones??'',false)
    ],async(f,u)=>{
      const objetivo=entero(f.get('objetivo'),1),acumulado=entero(f.get('ahorrado'));
      if(f.get('estado')==='completada'&&acumulado<objetivo)throw Error('Para completar la meta, el monto acumulado debe alcanzar el objetivo.');
      return guardar('metas_ahorro',{nombre:validacionTexto(f.get('nombre')),monto_objetivo:objetivo,
        monto_acumulado:acumulado,fecha_objetivo:f.get('fecha')||null,estado:f.get('estado'),observaciones:f.get('nota').trim()||null},m.id,u);
    });
    root.append(n('p','Las metas son un seguimiento manual. Actualizar una meta no mueve dinero entre tus cuentas.','muted'),
      boton('Nueva meta',()=>editar()),editor);
    if(!list('metas_ahorro').length)root.append(n('p','Aún no hay metas de ahorro.'));
    for(const m of list('metas_ahorro')){
      const p=n('progress');p.max=Number(m.monto_objetivo);p.value=Math.min(p.max,Number(m.monto_acumulado));p.setAttribute('aria-label',m.nombre);
      root.append(panel(m.nombre,n('p',`${clp(m.monto_acumulado)} de ${clp(m.monto_objetivo)} · ${m.estado}`),
        p,n('p',`Fecha objetivo: ${fecha(m.fecha_objetivo)}`),boton('Editar meta',()=>editar(m))));
    }
  }
  function proyecciones(root){
    selector(root);
    const editor=n('div');
    const rows=[...list('horas_extra')].sort((a,b)=>b.fecha.localeCompare(a.fecha));
    const minDia=suma(rows.filter(x=>x.tipo==='diurna'),x=>x.minutos);
    const minNoche=suma(rows.filter(x=>x.tipo==='nocturna'),x=>x.minutos);
    const horas=v=>`${Math.floor(v/60)} h ${v%60} min`;
    const editar=(x={})=>form(editor,x.id?'Editar horas extra':'Registrar horas extra',[
      date('fecha','Fecha trabajada',x.fecha??hoy()),
      sel('tipo','Tipo de hora',x.tipo,[['diurna','Diurna'],['nocturna','Nocturna, fin de semana o festivo']]),
      num('h','Horas',x.id?Math.floor(x.minutos/60):0,0,24),num('m','Minutos',x.id?x.minutos%60:0,0,59),
      tx('nota','Detalle (opcional)',x.detalle??'',false)
    ],async(f,u)=>{
      const min=entero(f.get('h'),0,24)*60+entero(f.get('m'),0,59);
      if(min<1||min>1440)throw Error('Registra una duración entre 1 minuto y 24 horas.');
      const dia=f.get('fecha');
      await guardar('horas_extra',{fecha:dia,tipo:f.get('tipo'),minutos:min,detalle:f.get('nota').trim()},x.id,u);
      if(uid()===u&&vista==='proyecciones')mes=dia.slice(0,7);
    });
    const lista=n('div',null,'mf-list');
    for(const x of rows){
      const row=n('div',null,'mf-row');
      row.append(n('span',`${fecha(x.fecha)} · ${claseHora(x.tipo)} · ${horas(x.minutos)}${x.detalle?' · '+x.detalle:''}`),
        boton('Editar',()=>editar(x)),boton('Eliminar',async e=>{
          const u=uid(),r=revision,b=e.currentTarget;
          if(!u||!confirm('¿Eliminar solo este registro de horas extra?'))return;
          b.disabled=true;
              try{
            exigir(await supabase.from('horas_extra').delete().eq('id',x.id).eq('user_id',u).select('id').single());
            if(valido(u,r))await abrir('proyecciones','Registro eliminado.');
          }catch{if(valido(u,r))alert('No se pudo eliminar el registro.');}
          finally{b.disabled=false;}
        }));
      lista.append(row);
    }
    if(!rows.length)lista.append(n('p','No hay horas extra registradas en este mes.'));
    root.append(panel('Horas extra del mes',
      n('p',`Diurnas: ${horas(minDia)} · Nocturnas, fin de semana y festivos: ${horas(minNoche)}`,'mf-kpi'),
      n('p',`Si te las pagan al mes siguiente, corresponden al período ${mesPago(mes+'-01')}.`,'muted'),
      boton('Registrar horas',()=>editar()),editor,lista));

    const f=n('form'),grid=n('div',null,'form-grid'),out=n('p','','mf-kpi');
    out.setAttribute('role','status');
    const b=n('button','Calcular estimación','mf-btn');b.type='submit';
    grid.append(num('base','Sueldo líquido base sin extras (CLP)',''),num('bonos','Bonos o ingresos adicionales (CLP)',0),
      num('descuentos','Descuentos adicionales estimados (CLP)',0),
      num('hd','Horas diurnas',Math.floor(minDia/60),0,744),num('md','Minutos diurnos',minDia%60,0,59),
      num('hn','Horas nocturnas o festivas',Math.floor(minNoche/60),0,744),num('mn','Minutos nocturnos o festivos',minNoche%60,0,59),
      num('td','Valor hora diurna (CLP)',0),num('tn','Valor hora nocturna o festiva (CLP)',0));
    f.append(grid,b,out);
    f.addEventListener('submit',e=>{
      e.preventDefault();
      try{
        const v=new FormData(f),i=(k,max=MAX)=>entero(v.get(k),0,max);
        const minDia=i('hd',744)*60+i('md',59),minNoche=i('hn',744)*60+i('mn',59),tasaDia=i('td'),tasaNoche=i('tn');
        if((minDia&&!tasaDia)||(minNoche&&!tasaNoche))throw Error('Ingresa el valor de cada tipo de hora que quieras sumar.');
        const x=calcularSueldo({base:i('base'),bonos:i('bonos'),descuentos:i('descuentos'),minDia,minNoche,tasaDia,tasaNoche});
        out.textContent=`Estimación: ${clp(x.total)} · Extra diurna: ${clp(x.extrasDia)} · Extra nocturna o festiva: ${clp(x.extrasNoche)}.`;
      }catch(error){out.textContent=error.message;}
    });
    root.append(panel('Simulador de sueldo',
      n('p','Parte de tu sueldo líquido habitual sin extras. Cambia las horas para comparar escenarios e ingresa las tarifas de tu liquidación. Si usas tarifas brutas, anota los descuentos adicionales estimados. No reemplaza tu liquidación.','muted'),f));
  }
  function descargar(contenido,nombre,tipo){
    const object=URL.createObjectURL(new Blob([contenido],{type:tipo}));
    const a=n('a');a.href=object;a.download=nombre;document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(object),2000);
  }
  function reportes(root){
    const info=n('p','','mf-status');info.setAttribute('role','status');
    const exportar=async(json,e)=>{
      const u=uid(),r=revision,b=e.currentTarget;
      if(!u||b.disabled)return;
      b.disabled=true;
      info.textContent='Preparando descarga…';
      try{
        const tablas=json?Object.keys(campos):['movimientos'];
        const result=Object.fromEntries(await Promise.all(tablas.map(async t=>[t,await leer(t,u)])));
        if(!valido(u,r))return;
        if(json)descargar(JSON.stringify({version:'1.0.0',fecha:hoy(),datos:result},null,2),`mis-finanzas-respaldo-${hoy()}.json`,'application/json;charset=utf-8');
        else {
          const rows=[['Fecha','Tipo','Descripción','Monto CLP','Estado','Vencimiento','Observaciones'],
            ...result.movimientos.sort((a,b)=>b.fecha.localeCompare(a.fecha)).map(x=>[x.fecha,x.tipo,x.descripcion,Number(x.monto),x.estado,x.fecha_vencimiento,x.observaciones])];
          descargar(csv(rows),`mis-finanzas-movimientos-${hoy()}.csv`,'text/csv;charset=utf-8');
        }
        info.textContent='Descarga preparada. Guárdala en un lugar privado.';
      }catch{if(valido(u,r))info.textContent='No se pudo generar el archivo. Vuelve a intentarlo.';}
      finally{b.disabled=false;}
    };
    root.append(panel('Descargas',
      n('p','El CSV de movimientos se puede abrir en Excel. El respaldo JSON incluye tus registros, no tus claves, y sirve como copia de consulta; no se importa automáticamente.','muted'),
      boton('Descargar movimientos en CSV',e=>exportar(false,e)),boton('Descargar respaldo JSON',e=>exportar(true,e)),info));
  }
  const renderers={tarjetas,deudas,calendario,proyecciones,ahorros,reportes};
  function indicadores(){
    if($('deuda-total'))$('deuda-total').textContent=data.deudas?clp(suma(data.deudas,x=>x.saldo_pendiente)):'—';
    if($('ahorros-totales'))$('ahorros-totales').textContent=data.metas_ahorro?clp(suma(data.metas_ahorro,x=>x.monto_acumulado)):'—';
  }
  async function abrir(nombre,mensaje=''){
    const u=uid(),r=++revision;
    if(!u)return;
    if(vista!==nombre||!mes)mes=hoy().slice(0,7);
    vista=nombre;
    flash=mensaje;
    const root=hosts[nombre]?$(hosts[nombre]):null;
    if(root)root.replaceChildren(n('p','Cargando…','muted'));
    if(!deps[nombre])return;
    try{
      const pairs=await Promise.all(deps[nombre].map(async k=>[k,await leer(k,u,{mes})]));
      if(!valido(u,r))return;
      Object.assign(data,Object.fromEntries(pairs));
      if(nombre==='inicio')indicadores();
      if(root){
        root.replaceChildren();
        if(flash){const p=n('p',flash,'mf-status');p.setAttribute('role','status');root.append(p);}
        renderers[nombre](root);
      }
    }catch{
      if(!valido(u,r))return;
      if(root)root.replaceChildren(n('p','No se pudo cargar esta sección.'),boton('Reintentar',()=>abrir(nombre)));
      else {delete data.deudas;delete data.metas_ahorro;indicadores();}
    }
  }
  function limpiar(){
    revision++;vista='';mes='';flash='';data={};
    for(const id of Object.values(hosts))$(id)?.replaceChildren();
    indicadores();
  }
  return {abrir,limpiar,indicadores};
}
