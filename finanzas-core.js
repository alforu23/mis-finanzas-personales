export const MONEDA = new Intl.NumberFormat('es-CL', {style:'currency',currency:'CLP',maximumFractionDigits:0});
export const MAX = 999999999999;
export function entero(v, min=0, max=MAX) {
  if (!/^\d+$/.test(String(v)) || !Number.isSafeInteger(Number(v)) || Number(v)<min || Number(v)>max)
    throw new Error('Revisa los números: deben ser enteros dentro del rango indicado.');
  return Number(v);
}
export function vencimiento(fecha, meses=0) {
  const [a,m,d] = fecha.split('-').map(Number);
  const fin = new Date(Date.UTC(a,m+meses,0));
  return [fin.getUTCFullYear(), String(fin.getUTCMonth()+1).padStart(2,'0'), String(Math.min(d,fin.getUTCDate())).padStart(2,'0')].join('-');
}
export function mesPago(fecha) {return vencimiento(fecha,1).slice(0,7);}
export const totalCuota = q => Number(q.monto_total ?? (Number(q.monto_capital||0)+Number(q.monto_interes||0)+Number(q.otros_cargos||0)));
export const saldoCuota = q => Math.max(0,totalCuota(q)-Number(q.monto_pagado));
export function planCuotas(total, cantidad, inicio) {
  const base=Math.floor(total/cantidad);
  return Array.from({length:cantidad},(_,i)=>({numero_cuota:i+1,fecha_vencimiento:vencimiento(inicio,i),monto_capital:base+(i<total%cantidad?1:0)}));
}
export function calcularSueldo({base,bonos,descuentos,minDia,minNoche,tasaDia,tasaNoche}) {
  const extrasDia=Math.round(minDia*tasaDia/60), extrasNoche=Math.round(minNoche*tasaNoche/60);
  return {extrasDia,extrasNoche,total:base+bonos-descuentos+extrasDia+extrasNoche};
}
export function csv(filas) {
  const celda = v => {
    let s=String(v??'');
    if(typeof v==='string' && /^\s*[=+\-@]|^[\t\r\n]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  };
  return '\uFEFF'+filas.map(f=>f.map(celda).join(';')).join('\r\n');
}
