/* ═══════════════════════════════════════
   CONFIG
   ═══════════════════════════════════════ */
const BODEGAS={CTM:['QSCTMBCTM','QSCTMTPLAZ','QSCTMTSXXI','COCTMTCENT','COCTMTMULT','COCTMTPLAZ'],CUN:['QSCUNBCUN','QSCUNTCLUB','QSCUNTLAKI','QSCUNTMULTI','QSCUNTNORT','QSCUNTPLAZ','COCUNTLAKI'],PLA:['QSPLABPLA','QSPLAYTEDEN','QSPLATVSOL'],CAR:['QSCARBCAR','QACARPALM','QSCARTQS']};
const IVAR={CTM:.08,CUN:.16,PLA:.16,CAR:.16};
const ML={tarjeta:'💳 Tarjeta',credito:'📋 Crédito Quality',efectivo_casa:'💵 Efectivo Casa',tarjeta_casa:'💳 Tarjeta Casa',monedero:'🪙 Monedero',efectivo:'Efectivo'};
const T_INIT=2*3600000,T_DELIV=32*3600000;

// Firebase RTDB (mismo proyecto que `js/app.js`)
const firebaseConfig=Object.freeze({
  apiKey:'AIzaSyAgBcDACIKlJ8BS4fSvrLYAcF1NUmddRGs',
  authDomain:'crmventas-e563d.firebaseapp.com',
  databaseURL:'https://crmventas-e563d-default-rtdb.firebaseio.com',
  projectId:'crmventas-e563d',
  storageBucket:'crmventas-e563d.firebasestorage.app',
  messagingSenderId:'109601744361',
  appId:'1:109601744361:web:652447a6f84b5516b99778',
});
const FB_ROOT='orderflow/of4';
let fbDb=null;
let fbConnected=false;
let fbSkipPersist=false;
let fbPersistTimer=null;

let orders=JSON.parse(localStorage.getItem('of4')||'[]');
let liberados=JSON.parse(localStorage.getItem('of4lib')||'[]');
let productos=JSON.parse(localStorage.getItem('of4prod')||'[]');
let fNum=parseInt(localStorage.getItem('of4n')||'1000');
let goalVenta=parseFloat(localStorage.getItem('of4gv')||'200000');
let goalNuevo=parseInt(localStorage.getItem('of4gn')||'7');
let goalProducto=parseInt(localStorage.getItem('of4gp')||'60');
let cancelIdx=null,folioIdx=null,goalType=null;
let pwCallback=null; // function to call after password check
const EDIT_PW='4730';

function save(){
  localStorage.setItem('of4',JSON.stringify(orders));
  localStorage.setItem('of4n',fNum+'');
  localStorage.setItem('of4lib',JSON.stringify(liberados));
  localStorage.setItem('of4prod',JSON.stringify(productos));
  scheduleFbPersist();
}
function saveGoals(){
  localStorage.setItem('of4gv',goalVenta);
  localStorage.setItem('of4gn',goalNuevo);
  localStorage.setItem('of4gp',goalProducto);
  scheduleFbPersist();
}
function fmt(n){return'$'+n.toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2});}
function gf(){fNum++;return'V'+new Date().getFullYear().toString().slice(-2)+String(new Date().getMonth()+1).padStart(2,'0')+'-'+fNum;}

function scheduleFbPersist(){
  if(!fbConnected||!fbDb||fbSkipPersist)return;
  if(fbPersistTimer)clearTimeout(fbPersistTimer);
  fbPersistTimer=setTimeout(persistToFirebase,350);
}

function persistToFirebase(){
  if(!fbConnected||!fbDb||fbSkipPersist)return;
  try{
    fbDb.ref(FB_ROOT).set({
      orders,
      liberados,
      productos,
      meta:{
        fNum,
        goalVenta,
        goalNuevo,
        goalProducto,
      },
      lastUpdate:new Date().toISOString(),
    }).catch((e)=>{
      console.warn('Firebase: error al guardar (set)',e?.code||e?.name,e?.message||e);
    });
  }catch(e){
    console.warn('No se pudo guardar en Firebase:',e);
  }
}

function applyRemoteState(remote){
  if(!remote||typeof remote!=='object')return;
  fbSkipPersist=true;
  if(Array.isArray(remote.orders))orders=remote.orders;
  if(Array.isArray(remote.liberados))liberados=remote.liberados;
  if(Array.isArray(remote.productos))productos=remote.productos;
  if(remote.meta&&typeof remote.meta==='object'){
    if(typeof remote.meta.fNum==='number')fNum=remote.meta.fNum;
    if(typeof remote.meta.goalVenta==='number')goalVenta=remote.meta.goalVenta;
    if(typeof remote.meta.goalNuevo==='number')goalNuevo=remote.meta.goalNuevo;
    if(typeof remote.meta.goalProducto==='number')goalProducto=remote.meta.goalProducto;
  }
  // rehidratar cache local también
  localStorage.setItem('of4',JSON.stringify(orders));
  localStorage.setItem('of4lib',JSON.stringify(liberados));
  localStorage.setItem('of4prod',JSON.stringify(productos));
  localStorage.setItem('of4n',String(fNum));
  localStorage.setItem('of4gv',String(goalVenta));
  localStorage.setItem('of4gn',String(goalNuevo));
  localStorage.setItem('of4gp',String(goalProducto));
  fbSkipPersist=false;
}

function initFirebase(){
  try{
    if(typeof firebase==='undefined'||!firebase.initializeApp||!firebase.database){
      console.warn('Firebase SDK no cargado (o bloqueado). Usando solo localStorage. Revisa la red, extensiones o el orden de los scripts en index.html.');
      return;
    }
    if(!firebase.apps.length)firebase.initializeApp(firebaseConfig);

    // Auth anónimo (si está habilitado en consola). Si falla, igual intentamos leer/escribir
    // (pero con reglas cerradas va a fallar hasta que lo habilites).
    if(firebase.auth){
      firebase.auth().signInAnonymously().catch((e)=>{
        console.warn('No se pudo iniciar sesión anónima:',e);
      });
    }

    fbDb=firebase.database();
    fbConnected=true;

    fbDb.ref(FB_ROOT).on('value',(snap)=>{
      const v=snap.val();
      if(v)applyRemoteState(v);
      // refrescar UI con estado remoto
      badges();
      recalcPay();
      stats();
      if(document.getElementById('tab-crm')?.classList.contains('active'))renderCRM();
      if(document.getElementById('tab-letras')?.classList.contains('active'))renderLetras();
      if(document.getElementById('tab-liberados')?.classList.contains('active'))renderLiberados();
      if(document.getElementById('tab-productos')?.classList.contains('active'))renderProductos();
    });

    // Si el nodo está vacío en Firebase, sube el estado local actual (primer arranque)
    fbDb.ref(FB_ROOT).get().then((snap)=>{
      if(!snap.exists())persistToFirebase();
    }).catch((e)=>{
      console.warn('Firebase: error al leer nodo inicial (get)',e?.code||e?.name,e?.message||e);
    });

    console.log('Firebase RTDB conectado',firebaseConfig.databaseURL,FB_ROOT);
  }catch(e){
    console.warn('Error al inicializar Firebase:',e);
  }
}

/* ═══ TABS ═══ */
function go(id){
  document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
  document.getElementById('tab-'+id)?.classList.add('active');
  document.querySelector('.tab-btn[data-tab="'+id+'"]')?.classList.add('active');
  if(id==='crm')renderCRM();
  if(id==='letras')renderLetras();
  if(id==='liberados')renderLiberados();
  if(id==='productos')renderProductos();
}
setInterval(()=>{document.getElementById('clk').textContent=new Date().toLocaleTimeString('es-MX');},1000);

/* ═══ Atiende "Otro" ═══ */
function togOtroAtiende(){
  document.getElementById('colOtroAtiende').style.display=document.getElementById('rAtiende').value==='_otro'?'flex':'none';
}

/* ═══════════════════════════════════════
   REGISTRO
   ═══════════════════════════════════════ */
function onPlazaChange(){
  const p=document.getElementById('rPlaza').value;
  const c=document.getElementById('bodegaCont');
  if(!p||!BODEGAS[p]){c.innerHTML='<p style="font-size:12px;color:var(--t4)">Selecciona plaza</p>';recalcAll();return;}
  c.innerHTML=BODEGAS[p].map(b=>`<label class="alm-l"><input type="checkbox" value="${b}"> ${b}</label>`).join('');
  recalcAll();
}

let prid=0;
function addProdRow(){
  prid++;const tr=document.createElement('tr');tr.dataset.r=prid;
  tr.innerHTML=`<td><input type="text" placeholder="SKU / ID" class="p-id" style="font-family:'JetBrains Mono',monospace;font-weight:600"></td><td><input type="number" min="1" value="1" class="p-qty" oninput="recalcAll()" style="width:55px;text-align:center"></td><td><input type="text" placeholder="Descripción" class="p-desc"></td><td><input type="number" step=".01" min="0" placeholder="0.00" class="p-price" oninput="recalcAll()"></td><td class="mono p-iva" style="font-family:'JetBrains Mono',monospace;font-size:12px;color:var(--t3)">$0.00</td><td class="mono p-sub" style="font-family:'JetBrains Mono',monospace;font-size:12px;color:var(--accent)">$0.00</td><td><button class="rm" onclick="this.closest('tr').remove();recalcAll()">✕</button></td>`;
  document.getElementById('prodBody').appendChild(tr);
}

function getRate(){return IVAR[document.getElementById('rPlaza').value]||.16;}
function recalcAll(){
  const r=getRate();let t=0;
  document.querySelectorAll('#prodBody tr').forEach(tr=>{
    const p=parseFloat(tr.querySelector('.p-price')?.value)||0;
    const q=parseInt(tr.querySelector('.p-qty')?.value)||1;
    const iv=p*q*r;
    tr.querySelector('.p-iva').textContent=fmt(iv);tr.querySelector('.p-sub').textContent=fmt(p*q+iv);t+=p*q+iv;
  });
  document.getElementById('totalGen').textContent=fmt(t);recalcPay();
}

function recalcPay(){
  let total=0;const r=getRate();
  document.querySelectorAll('#prodBody tr').forEach(tr=>{const p=parseFloat(tr.querySelector('.p-price')?.value)||0;const q=parseInt(tr.querySelector('.p-qty')?.value)||1;total+=p*q*(1+r);});
  const eng=parseFloat(document.getElementById('rEngAmt').value)||0;
  const resto=Math.max(0,total-eng);
  document.getElementById('rResto').value=fmt(resto);
  const em=document.getElementById('rEngMet').value,rm=document.getElementById('rResMet').value;
  let h=`<div class="pay-row"><span class="k">Total con IVA</span><span class="vv">${fmt(total)}</span></div>`;
  if(eng>0)h+=`<div class="pay-row"><span class="k">(-) Enganche (${ML[em]||'—'})</span><span class="vv">${fmt(eng)}</span></div>`;
  h+=`<div class="pay-row remaining"><span class="k">Resto</span><span class="vv">${fmt(resto)}</span></div>`;
  if(rm)h+=`<div class="pay-row ${rm==='credito'?'credit':''}"><span class="k">Método resto</span><span class="vv">${ML[rm]}</span></div>`;
  document.getElementById('paySummary').innerHTML=h;
  const tE=(em==='tarjeta')?eng:0,tR=(rm==='tarjeta'||rm==='tarjeta_casa')?resto:0;
  document.getElementById('cardAlert').style.display=(total>0&&(tE+tR)>=(total*.5))?'block':'none';
  document.getElementById('creditAlert').style.display=(rm==='credito'&&resto>0)?'block':'none';
  const isMonedero=(rm==='monedero'&&resto>0)||(em==='monedero'&&eng>=total);
  document.getElementById('monederoAlert').style.display=isMonedero?'block':'none';
}

function enviarVenta(){
  let at=document.getElementById('rAtiende').value;
  if(at==='_otro'){at=document.getElementById('rOtroAtiende').value.trim();if(!at)return alert('Ingresa el nombre de quien atiende.');}
  if(!at)return alert('Selecciona quién atiende.');
  const cl=document.getElementById('rCliente').value.trim();
  const pl=document.getElementById('rPlaza').value;
  if(!cl)return alert('Nombre del cliente.');if(!pl)return alert('Selecciona plaza.');
  const bods=[];document.querySelectorAll('#bodegaCont input:checked').forEach(c=>bods.push(c.value));
  if(!bods.length)return alert('Selecciona bodega(s).');
  const rate=getRate();const prods=[];let sinIVA=0,conIVA=0;
  document.querySelectorAll('#prodBody tr').forEach(tr=>{
    const id=tr.querySelector('.p-id').value.trim(),desc=tr.querySelector('.p-desc').value.trim(),price=parseFloat(tr.querySelector('.p-price')?.value)||0,qty=parseInt(tr.querySelector('.p-qty')?.value)||1;
    if(id&&price>0){const iv=price*qty*rate;prods.push({id,qty,desc,price,iva:iv,subtotal:price*qty+iv,verified:false});sinIVA+=price*qty;conIVA+=price*qty+iv;}
  });
  if(!prods.length)return alert('Agrega producto(s).');
  const engAmt=parseFloat(document.getElementById('rEngAmt').value)||0;
  const engMet=document.getElementById('rEngMet').value;
  const resAmt=Math.max(0,conIVA-engAmt);
  const resMet=document.getElementById('rResMet').value;
  if(engAmt>0&&!engMet)return alert('Método del enganche.');
  if(resAmt>0&&!resMet)return alert('Método del resto.');
  const tE=(engMet==='tarjeta')?engAmt:0,tR=(resMet==='tarjeta'||resMet==='tarjeta_casa')?resAmt:0;
  const needsCard=conIVA>0&&(tE+tR)>=(conIVA*.5);
  const isCredito=resMet==='credito';
  const esMonedero=(resMet==='monedero')||(engMet==='monedero'&&engAmt>=conIVA);
  const esNuevo=document.getElementById('rNuevo').checked;
  const cupon={aplicado:document.getElementById('rCupon').checked,codigo:document.getElementById('rCuponCode').value.trim(),descripcion:document.getElementById('rCuponDesc').value.trim()};
  let folio=document.getElementById('rFolio').value.trim()||gf();

  orders.push({
    folio,cliente:cl,plaza:pl,vendedor:at,bodegas:bods,esNuevo,esMonedero,cupon,
    products:prods,totalSinIVA:sinIVA,totalConIVA:conIVA,ivaRate:rate,
    enganche:{monto:engAmt,metodo:engMet},resto:{monto:resAmt,metodo:resMet},
    needsCard,isCredito,arrivedAt:Date.now(),verifiedAt:null,
    confirmado:null,
    recepcion:{tercero:false,nombre:'',parentesco:'',telefono:'',ineOk:false},
    tarjeta:{terminacion:'',titular:'',banco:''},
    entregaRealizada:false,fechaEntregaProg:'',folioEntrega:'',fechaEntrega:null,tiempoTotal:null,
    letras:null,cancelled:false,cancelacion:null,open:false
  });
  save();badges();resetForm();go('crm');
}

function resetForm(){
  ['rFolio','rCliente','rEngAmt','rOtroAtiende','rCuponCode','rCuponDesc'].forEach(x=>document.getElementById(x).value='');
  ['rAtiende','rPlaza','rEngMet','rResMet'].forEach(x=>document.getElementById(x).value='');
  document.getElementById('rNuevo').checked=false;
  document.getElementById('rCupon').checked=false;
  document.getElementById('colCuponCode').style.display='none';
  document.getElementById('colCuponDesc').style.display='none';
  document.getElementById('colOtroAtiende').style.display='none';
  document.getElementById('bodegaCont').innerHTML='<p style="font-size:12px;color:var(--t4)">Selecciona plaza</p>';
  document.getElementById('prodBody').innerHTML='';prid=0;addProdRow();
  document.getElementById('cardAlert').style.display='none';
  document.getElementById('creditAlert').style.display='none';
  document.getElementById('monederoAlert').style.display='none';
  recalcAll();
}

function togCupon(){
  const on=document.getElementById('rCupon').checked;
  document.getElementById('colCuponCode').style.display=on?'flex':'none';
  document.getElementById('colCuponDesc').style.display=on?'flex':'none';
}

/* ═══════════════════════════════════════
   CRM — Uses onchange/onblur to save without full re-render
   ═══════════════════════════════════════ */
function renderCRM(){
  const list=document.getElementById('crmList');
  const fv=document.getElementById('fVend').value,fe=document.getElementById('fEst').value;
  const sq=(document.getElementById('globalSearch').value||'').toLowerCase();
  let fl=orders.map((o,i)=>({o,i})).filter(({o})=>{
    if(fv&&o.vendedor!==fv)return false;
    if(fe&&estado(o)!==fe)return false;
    if(sq&&!(o.folio+o.cliente+o.vendedor+o.plaza).toLowerCase().includes(sq))return false;
    return true;
  });
  // Sort: active first, completed/cancelled at bottom
  fl.sort((a,b)=>{
    const ord={esperando:0,proceso:1,entregado:2,cancelado:3};
    return ord[estado(a.o)]-ord[estado(b.o)];
  });
  if(!fl.length){list.innerHTML='<div class="crm-empty"><div class="icon">📭</div><div style="font-size:15px;font-weight:600;color:var(--t2)">Sin ventas</div></div>';stats();return;}
  list.innerHTML=fl.map(({o,i})=>renderCard(o,i)).join('');
  stats();
}

function estado(o){
  if(o.cancelled)return'cancelado';
  if(o.folioEntrega)return'entregado';
  if(o.confirmado)return'proceso';
  return'esperando';
}

function renderCard(o,idx){
  if(o.cancelled){
    const cn=o.cancelacion||{};
    return`<div class="order-card cancelled"><div class="order-header" onclick="tog(${idx})">
      <span class="folio">${o.folio}</span><span class="cliente">${o.cliente}${o.esNuevo?' <span class="new-badge">⭐ Nuevo</span>':''}</span>
      <span class="city-tag">${o.plaza}</span><span style="font-size:12px;color:var(--t3)">${o.vendedor}</span>
      <div class="meta"><span class="status-chip cancelado">CANCELADO</span></div>
    </div><div class="order-body"${o.open?' style="display:block"':''}>
      <p style="color:var(--danger);font-size:13px;padding:8px 0">${cn.tipo==='reemplazo'?'Cancelación por orden nueva':'Cancelación definitiva'}${cn.tipo==='cliente_no_confirma'?' — Cliente no confirma':''}</p>
      ${cn.tipo==='reemplazo'?`<div style="margin-top:8px;display:flex;align-items:center;gap:10px">
        <span style="font-size:12px;color:var(--t3)">Folio reemplazo:</span>
        ${cn.folioNuevo?`<span class="mono" style="font-weight:700;color:var(--accent)">${cn.folioNuevo}</span>`:`<button class="btn btn-outline btn-xs" onclick="openFolioM(${idx})">+ Agregar folio</button>`}
      </div>`:''}
    </div></div>`;
  }

  const allV=o.products.every(p=>p.verified);
  const tb=timerBadge(o);const sc=statusChip(o);
  const isDone=!!o.folioEntrega;
  const ed=o._editing; // editing mode unlocks all

  const s1=o.confirmado===true?'completed':o.confirmado===false?'completed':'active';
  const s2=ed?'active':(o.confirmado===true?(allV?'completed':'active'):'locked');
  const cardDone=!!(o.tarjeta.terminacion&&o.tarjeta.titular);
  const s3=o.needsCard?(ed?'active':(o.confirmado&&allV?(cardDone?'completed':'active'):'locked')):'skip';
  const cardOk=o.needsCard?cardDone:true;
  const stepN=o.needsCard?4:3;
  const sRec=ed?'active':((o.confirmado&&allV&&cardOk)?'active':'locked');
  const ineOk=o.recepcion.tercero?o.recepcion.ineOk:true;
  const prevAll=ed||!!(o.confirmado&&allV&&cardOk&&ineOk);
  const sEnt=ed?'active':(prevAll?(o.entregaRealizada?'completed':'active'):'locked');
  const sFol=ed?'active':(o.entregaRealizada?(o.folioEntrega?'completed':'active'):'locked');

  // Verificación per product
  const vfyH=o.products.map((p,pi)=>`<div class="vfy-item">
    <input type="checkbox" ${p.verified?'checked':''} onchange="vfy(${idx},${pi})" ${s2==='locked'?'disabled':''}>
    <span class="mono" style="font-weight:600;font-size:12px">${p.id}</span>
    <span style="color:var(--t3)">×${p.qty||1} ${p.desc||''}</span>
    <span class="alm-ref">${o.bodegas.join(', ')}</span>
  </div>`).join('');

  // Recepción
  const recH=`<div>
    <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
      <input type="checkbox" id="t-${idx}" ${o.recepcion.tercero?'checked':''} onchange="togTercero(${idx})" style="accent-color:var(--warn)">
      <label for="t-${idx}" style="cursor:pointer;text-transform:none;letter-spacing:0;font-size:11px">¿Recibe otra persona?</label>
    </div>
    ${o.recepcion.tercero?`
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
        <div style="flex:1;min-width:100px"><label style="font-size:9px">Nombre</label>
          <input type="text" value="${esc(o.recepcion.nombre)}" placeholder="Nombre" onblur="uf(${idx},'recepcion.nombre',this.value)"></div>
        <div style="flex:1;min-width:80px"><label style="font-size:9px">Parentesco</label>
          <input type="text" value="${esc(o.recepcion.parentesco)}" placeholder="Parentesco" onblur="uf(${idx},'recepcion.parentesco',this.value)"></div>
        <div style="flex:1;min-width:100px"><label style="font-size:9px">Teléfono</label>
          <input type="text" value="${esc(o.recepcion.telefono||'')}" placeholder="10 dígitos" onblur="uf(${idx},'recepcion.telefono',this.value)"></div>
      </div>
      <div class="ine-box" style="margin-top:6px">⚠️ Recibe tercero — INE del titular.
        ${o.recepcion.ineOk?'<div style="margin-top:4px;color:var(--success);font-weight:600">✅ INE Verificada</div>':`<button class="btn btn-warn btn-sm" style="margin-top:4px;width:100%" onclick="uf(${idx},'recepcion.ineOk',true)">🪪 Confirmar INE</button>`}
      </div>`:''}
  </div>`;

  // Tarjeta
  const tarjH=o.needsCard?`<div class="pipe-step ${s3==='skip'?'':s3}">
    <div class="sn">Paso 3</div><div class="st">Datos Tarjeta</div>
    <div class="sc">
      <p style="font-size:9px;color:var(--warn);margin-bottom:6px">⚠ ≥50% tarjeta</p>
      <label style="font-size:9px">Terminación</label>
      <input type="text" maxlength="4" value="${esc(o.tarjeta.terminacion)}" placeholder="0000" onblur="uf(${idx},'tarjeta.terminacion',this.value)" ${s3==='locked'?'disabled':''}>
      <label style="font-size:9px;margin-top:4px;display:block">Titular</label>
      <input type="text" value="${esc(o.tarjeta.titular)}" placeholder="Titular" onblur="uf(${idx},'tarjeta.titular',this.value)" ${s3==='locked'?'disabled':''}>
      <label style="font-size:9px;margin-top:4px;display:block">Banco</label>
      <input type="text" value="${esc(o.tarjeta.banco||'')}" placeholder="Banco" onblur="uf(${idx},'tarjeta.banco',this.value)" ${s3==='locked'?'disabled':''}>
    </div>
  </div>`:'';

  return`<div class="order-card${o.open?' open':''}${isDone?' done-card':''}" id="oc-${idx}">
    <div class="order-header" onclick="tog(${idx})">
      <span class="folio">${o.folio}</span>
      <span class="cliente">${o.cliente}${o.esNuevo?' <span class="new-badge">⭐ Nuevo</span>':''}</span>
      <span class="city-tag">${o.plaza}</span>
      <span style="font-size:12px;color:var(--t3)">${o.vendedor}</span>
      <div class="meta">
        <span class="mono" style="font-size:11px;color:var(--t2)">${fmt(o.totalConIVA)}</span>
        ${o.esMonedero?'<span style="font-size:9px;padding:2px 6px;border-radius:4px;background:var(--s3);color:var(--t3);font-weight:600">🪙 MONEDERO</span>':''}
        ${sc}
        <div style="text-align:center"><span class="timer-badge ${tb.cls}">${tb.txt}</span><div class="timer-label">${tb.label}</div></div>
      </div>
    </div>
    <div class="order-body">
      <div class="ig">
        <div class="ic"><div class="l">Sin IVA</div><div class="v mono">${fmt(o.totalSinIVA)}</div></div>
        <div class="ic"><div class="l">Con IVA</div><div class="v mono">${fmt(o.totalConIVA)}</div></div>
        <div class="ic"><div class="l">Enganche (${ML[o.enganche.metodo]||'—'})</div><div class="v mono">${fmt(o.enganche.monto)}</div></div>
        <div class="ic"><div class="l">Resto (${ML[o.resto.metodo]||'—'})</div><div class="v mono">${fmt(o.resto.monto)}</div></div>
        <div class="ic"><div class="l">Bodega(s)</div><div class="v" style="font-size:10px">${o.bodegas.join(', ')}</div></div>
        <div class="ic"><div class="l">IVA</div><div class="v">${Math.round(o.ivaRate*100)}%</div></div>
        ${o.cupon&&o.cupon.aplicado?`<div class="ic" style="border-color:var(--success);background:var(--success-dim)"><div class="l">🎟️ Cupón</div><div class="v">${o.cupon.codigo||'—'}${o.cupon.descripcion?' — '+o.cupon.descripcion:''}</div></div>`:''}
      </div>
      <div class="pipeline">
        <div class="pipe-step ${s1}"><div class="sn">Paso 1</div><div class="st">Confirmación</div>
          <div class="sc">${o.confirmado===null?`<select onchange="confirmar(${idx},this.value)"><option value="">Esperando…</option><option value="si">✅ Sí</option><option value="no">❌ No</option></select>`:o.confirmado?'<span style="color:var(--success);font-weight:600">✅ Confirmado</span>':'<span style="color:var(--danger);font-weight:600">❌ Rechazado</span>'}</div>
        </div>
        <div class="pipe-step ${s2}"><div class="sn">Paso 2</div><div class="st">Verificar Buen Estado</div>
          <div class="sc"><div class="vfy">${vfyH}</div>${allV&&o.confirmado?'<div style="margin-top:6px;color:var(--success);font-size:10px;font-weight:600">✓ Verificado — Timer 32h</div>':''}</div>
        </div>
        ${tarjH}
        <div class="pipe-step ${sRec}"><div class="sn">Paso ${stepN}</div><div class="st">Recepción</div><div class="sc">${recH}</div></div>
        <div class="pipe-step ${sEnt}"><div class="sn">Paso ${stepN+1}</div><div class="st">Entrega</div>
          <div class="sc">
            <label style="font-size:9px">Fecha de entrega</label>
            <input type="date" value="${o.fechaEntregaProg||''}" onblur="uf(${idx},'fechaEntregaProg',this.value)" ${sEnt==='locked'?'disabled':''}>
            ${o.entregaRealizada?`<span style="color:var(--success);font-weight:600;display:block;margin-top:6px">✅ Entregado</span>${o.tiempoTotal?`<div style="font-size:10px;color:var(--t3)">Tiempo: ${o.tiempoTotal}</div>`:''}`
            :`<button class="btn btn-accent btn-sm" ${!prevAll?'disabled':''} onclick="marcarEntrega(${idx})" style="width:100%;margin-top:6px">Marcar Entregado</button>
              ${o.recepcion.tercero&&!o.recepcion.ineOk?'<p style="font-size:9px;color:var(--warn);margin-top:4px">⚠ Confirma INE</p>':''}`}
          </div>
        </div>
        <div class="pipe-step ${sFol}"><div class="sn">Paso ${stepN+2}</div><div class="st">Folio Entrega</div>
          <div class="sc"><label style="font-size:9px">Folio</label>
            <input type="text" value="${esc(o.folioEntrega)}" placeholder="EMB-XXXX" onblur="setFolio(${idx},this.value)" ${sFol==='locked'?'disabled':''}>
            ${o.folioEntrega?'<div style="margin-top:4px;color:var(--success);font-size:10px;font-weight:600">✓ Completado</div>':''}
          </div>
        </div>
      </div>
      ${!o.entregaRealizada?`<div class="cancel-bar"><button class="btn btn-danger btn-sm" onclick="openCancel(${idx})">✕ Cancelar</button></div>`
        :ed?`<div class="cancel-bar"><button class="btn btn-accent btn-sm" onclick="saveOrder(${idx})">✓ Guardar cambios</button><span style="font-size:11px;color:var(--warn)">🔓 Modo edición activo</span></div>`
        :`<div class="cancel-bar"><button class="btn btn-outline btn-sm" onclick="editOrder(${idx})">🔒 Editar orden</button></div>`}
    </div>
  </div>`;
}

function esc(s){return(s||'').replace(/"/g,'&quot;').replace(/</g,'&lt;');}

/* ═══ CRM ACTIONS — use onblur so typing isn't interrupted ═══ */
function tog(i){orders[i].open=!orders[i].open;renderCRM();}

function confirmar(i,v){
  if(!v)return;orders[i].confirmado=v==='si';
  if(v==='no'){orders[i].cancelled=true;orders[i].cancelacion={tipo:'cliente_no_confirma',folioNuevo:''};}
  save();renderCRM();badges();
}

function vfy(oi,pi){
  orders[oi].products[pi].verified=!orders[oi].products[pi].verified;
  const allV=orders[oi].products.every(p=>p.verified);
  orders[oi].verifiedAt=allV?orders[oi].verifiedAt||Date.now():null;
  save();renderCRM();
}

/* uf: update field — saves without re-render */
function uf(i,path,val){
  const parts=path.split('.');let obj=orders[i];
  for(let k=0;k<parts.length-1;k++)obj=obj[parts[k]];
  obj[parts[parts.length-1]]=val;
  save();
  // Only re-render for state-changing fields
  if(path==='recepcion.ineOk'||path==='recepcion.tercero')renderCRM();
}

function togTercero(i){orders[i].recepcion.tercero=!orders[i].recepcion.tercero;orders[i].recepcion.ineOk=false;save();renderCRM();}

function marcarEntrega(i){
  orders[i].entregaRealizada=true;orders[i].fechaEntrega=Date.now();
  const d=Date.now()-orders[i].arrivedAt;
  orders[i].tiempoTotal=Math.floor(d/3600000)+'h '+Math.floor((d%3600000)/60000)+'m';
  if(orders[i].isCredito)orders[i].letras=genLetras(orders[i].arrivedAt);
  save();renderCRM();badges();
}

function setFolio(i,v){orders[i].folioEntrega=v;save();renderCRM();}

function editOrder(i){
  requirePw(()=>{
    orders[i]._editing=true;
    orders[i].open=true;
    save();renderCRM();
  });
}

function saveOrder(i){
  orders[i]._editing=false;
  save();renderCRM();
}

/* ═══ CANCEL ═══ */
function openCancel(i){cancelIdx=i;document.getElementById('cmFolio').textContent=orders[i].folio;document.getElementById('cmType').value='definitiva';openModal('cancelModal');}
function confirmCancel(){
  if(cancelIdx===null)return;
  orders[cancelIdx].cancelled=true;orders[cancelIdx].cancelacion={tipo:document.getElementById('cmType').value,folioNuevo:''};
  save();closeModal('cancelModal');renderCRM();badges();
}
function openFolioM(i){folioIdx=i;document.getElementById('fmFolio').textContent=orders[i].folio;document.getElementById('fmNewFolio').value='';openModal('folioModal');}
function saveFolioR(){if(folioIdx===null)return;orders[folioIdx].cancelacion.folioNuevo=document.getElementById('fmNewFolio').value.trim();save();closeModal('folioModal');renderCRM();}

/* ═══ GOALS ═══ */
function editGoal(type){
  goalType=type;
  const titles={venta:'Meta de Venta (sin IVA)',nuevo:'Meta de Clientes Nuevos',producto:'Meta de Productos en Sitio'};
  const labels={venta:'Monto ($)',nuevo:'Cantidad',producto:'Cantidad'};
  const vals={venta:goalVenta,nuevo:goalNuevo,producto:goalProducto};
  document.getElementById('gmTitle').textContent=titles[type];
  document.getElementById('gmLabel').textContent=labels[type];
  document.getElementById('gmValue').value=vals[type];
  openModal('goalModal');
}
function saveGoal(){
  const v=parseFloat(document.getElementById('gmValue').value)||0;
  if(goalType==='venta')goalVenta=v;else if(goalType==='nuevo')goalNuevo=Math.round(v);else if(goalType==='producto')goalProducto=Math.round(v);
  saveGoals();closeModal('goalModal');stats();renderProductos();
  document.getElementById('goalLabel').textContent=fmt(goalVenta);
  document.getElementById('goalNewLabel').textContent=goalNuevo;
  document.getElementById('goalProdLabel').textContent=goalProducto;
  document.getElementById('goalProdLabel2').textContent=goalProducto;
}

/* ═══ TIMERS ═══ */
function timerBadge(o){
  if(o.cancelled)return{cls:'cancelled',txt:'✕',label:'cancelado'};
  if(o.folioEntrega)return{cls:'done',txt:'✓ Listo',label:'completado'};
  if(o.entregaRealizada)return{cls:'done',txt:'✓',label:'falta folio'};
  if(o.verifiedAt){const r=T_DELIV-(Date.now()-o.verifiedAt);if(r<=0)return{cls:'overdue',txt:'⚠ VENCIDO',label:'entrega 32h'};return{cls:'delivery',txt:'⏱ '+fmtMs(r),label:'entrega 32h'};}
  const r=T_INIT-(Date.now()-o.arrivedAt);if(r<=0)return{cls:'overdue',txt:'⚠ VENCIDO',label:'verif. 2h'};return{cls:'running',txt:'⏱ '+fmtMs(r),label:'verif. 2h'};
}
function statusChip(o){
  if(o.cancelled)return'<span class="status-chip cancelado">CANCELADO</span>';
  if(o.folioEntrega)return'<span class="status-chip entregado">✅ Completado</span>';
  if(o.entregaRealizada)return'<span class="status-chip entregado">📦 Entregado</span>';
  if(o.verifiedAt)return'<span class="status-chip proceso">🚚 Entrega</span>';
  if(o.confirmado)return'<span class="status-chip proceso">🔄 Proceso</span>';
  return'<span class="status-chip esperando">⏳ Esperando</span>';
}
function fmtMs(ms){const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor((s%3600)/60),ss=s%60;return h+'h '+String(m).padStart(2,'0')+'m '+String(ss).padStart(2,'0')+'s';}

function stats(){
  const done=orders.filter(o=>o.folioEntrega&&!o.cancelled);
  const act=orders.filter(o=>!o.cancelled&&!o.folioEntrega);
  const nw=orders.filter(o=>o.esNuevo&&o.folioEntrega&&!o.cancelled);
  // Liberados: only en_tienda with embarque filled and within 15 days
  const libNew=liberados.filter(l=>l.compro&&l.enTiempo&&l.canal==='en_tienda'&&l.folioEmbarque);
  const totalNew=nw.length+libNew.length;
  // Exclude monedero from sales totals for goals
  const doneForGoal=done.filter(o=>!o.esMonedero);
  const si=doneForGoal.reduce((s,o)=>s+o.totalSinIVA,0),ci=doneForGoal.reduce((s,o)=>s+o.totalConIVA,0);
  document.getElementById('stDone').textContent=done.length;
  document.getElementById('stActive').textContent=act.length;
  document.getElementById('stSinIVA').textContent=fmt(si);
  document.getElementById('stConIVA').textContent=fmt(ci);
  document.getElementById('stNew').textContent=totalNew;
  const p=Math.min(100,(si/goalVenta)*100);
  document.getElementById('goalBar').style.width=p+'%';
  document.getElementById('goalBar').className='progress-fill '+(p>=100?'green':'accent');
  document.getElementById('goalLabel').textContent=fmt(goalVenta);
  const pn=Math.min(100,(totalNew/goalNuevo)*100);
  document.getElementById('goalNewBar').style.width=pn+'%';
  document.getElementById('goalNewBar').className='progress-fill '+(pn>=100?'green':'warn');
  document.getElementById('goalNewLabel').textContent=goalNuevo;
}
function badges(){
  document.getElementById('crmBadge').textContent=orders.filter(o=>!o.cancelled).length;
  document.getElementById('letrasBadge').textContent=orders.filter(o=>o.letras&&o.letras.length).length;
  document.getElementById('libBadge').textContent=liberados.filter(l=>!l.compro&&new Date(l.fechaLimite)>=new Date()).length;
  document.getElementById('prodBadge').textContent=productos.filter(p=>!p.enSitio).length;
}

/* ═══════════════════════════════════════
   LETRAS — inline table, grace periods
   15→18 and 30→3 (del mes siguiente)
   ═══════════════════════════════════════ */
function genLetras(ts){
  const d=new Date(ts);
  const sched=[{m:0,day:15},{m:1,day:1},{m:1,day:15},{m:2,day:1},{m:2,day:15},{m:3,day:1},{m:3,day:15},{m:4,day:1}];
  return sched.map((s,i)=>{
    let f=new Date(d.getFullYear(),d.getMonth()+s.m,s.day);
    if(f<=d)f.setMonth(f.getMonth()+1);
    return{num:i+1,fecha:f.toISOString(),pagado:false,obligatoria:i<4};
  });
}

function letraStatus(l){
  if(l.pagado)return{cls:'pagado',txt:'✓ Pagado'};
  const now=new Date();const fd=new Date(l.fecha);
  const day=fd.getDate();
  // Grace: if due 15th → a tiempo until 18th; if due 1st → a tiempo until 3rd
  let graceEnd;
  if(day===15){graceEnd=new Date(fd.getFullYear(),fd.getMonth(),18,23,59,59);}
  else{graceEnd=new Date(fd.getFullYear(),fd.getMonth(),3,23,59,59);}
  if(now<=graceEnd)return{cls:'a-tiempo',txt:'A tiempo'};
  if(now>graceEnd)return{cls:'vencido',txt:'⚠ Vencido'};
  return{cls:'pendiente',txt:'Pendiente'};
}

function renderLetras(){
  const list=document.getElementById('letrasList');
  const cl=orders.filter(o=>o.letras&&o.letras.length&&!o.cancelled);
  if(!cl.length){list.innerHTML='<div class="crm-empty"><div class="icon">💳</div><div style="font-size:15px;font-weight:600;color:var(--t2)">Sin ventas a crédito</div></div>';return;}

  list.innerHTML=cl.map(o=>{
    const idx=orders.indexOf(o);
    const paid=o.letras.filter(l=>l.pagado).length;
    const tot=o.letras.length;
    const reqPaid=o.letras.filter(l=>l.obligatoria&&l.pagado).length;
    const pct=Math.round((paid/tot)*100);
    const allPaid=paid===tot;
    const hasOverdue=o.letras.some(l=>{const st=letraStatus(l);return st.cls==='vencido';});
    const isOpen=o._letrasOpen;

    const rowsH=o.letras.map((l,li)=>{
      const fd=new Date(l.fecha);
      const st=letraStatus(l);
      return`<tr>
        <td style="font-weight:700">Letra ${l.num}</td>
        <td><span class="ltag ${l.obligatoria?'req':'opt'}">${l.obligatoria?'Obligatoria':'Opcional'}</span></td>
        <td>${fd.toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'})}</td>
        <td>${l.fecha?getGrace(fd):''}</td>
        <td><span class="letra-status ${st.cls}">${st.txt}</span></td>
        <td><input type="checkbox" ${l.pagado?'checked':''} onchange="togLetra(${idx},${li})" style="accent-color:var(--success);width:16px;height:16px"></td>
      </tr>`;
    }).join('');

    return`<div class="letra-row${isOpen?' open':''}" id="lr-${idx}">
      <div class="letra-header" onclick="togLetraRow(${idx})">
        <span style="font-size:12px;color:var(--t4);transition:transform .2s;display:inline-block;${isOpen?'transform:rotate(90deg)':''}">▶</span>
        <span class="mono" style="font-weight:700;color:var(--purple);font-size:14px">${o.folio}</span>
        <span style="font-weight:600">${o.cliente}</span>
        <span class="mono" style="font-size:12px">${fmt(o.resto.monto)}</span>
        <span style="font-size:12px;color:var(--t3)">${o.vendedor}</span>
        <div style="margin-left:auto;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:6px;min-width:100px">
            <div class="progress-bar" style="flex:1;min-width:60px"><div class="progress-fill ${allPaid?'green':'accent'}" style="width:${pct}%"></div></div>
            <span class="mono" style="font-size:11px">${paid}/${tot}</span>
          </div>
          <span style="font-size:10px;color:var(--t3)">Oblig: ${reqPaid}/4</span>
          ${allPaid?'<span class="status-chip entregado">LIQUIDADO</span>':hasOverdue?'<span class="status-chip cancelado">VENCIDO</span>':'<span class="status-chip proceso">EN CURSO</span>'}
        </div>
      </div>
      <div class="letra-body">
        <table class="letras-table">
          <thead><tr><th>Letra</th><th>Tipo</th><th>Fecha</th><th>Gracia</th><th>Estado</th><th>Pagado</th></tr></thead>
          <tbody>${rowsH}</tbody>
        </table>
      </div>
    </div>`;
  }).join('');
}

function getGrace(fd){
  const day=fd.getDate();
  if(day===15){
    const ge=new Date(fd.getFullYear(),fd.getMonth(),18);
    return'15 al 18 '+ge.toLocaleDateString('es-MX',{month:'short'});
  }
  const ge=new Date(fd.getFullYear(),fd.getMonth(),3);
  return'30 al 3 '+ge.toLocaleDateString('es-MX',{month:'short'});
}

function togLetraRow(i){orders[i]._letrasOpen=!orders[i]._letrasOpen;renderLetras();}
function togLetra(oi,li){orders[oi].letras[li].pagado=!orders[oi].letras[li].pagado;save();renderLetras();}

/* ═══ MODALS ═══ */
function openModal(id){document.getElementById(id).classList.add('open');}
function closeModal(id){document.getElementById(id).classList.remove('open');}
document.querySelectorAll('.modal-overlay').forEach(ov=>{ov.addEventListener('click',e=>{if(e.target===ov)ov.classList.remove('open');});});

/* ═══════════════════════════════════════
   PASSWORD SYSTEM
   ═══════════════════════════════════════ */
function onSearch(){if(document.getElementById('tab-crm').classList.contains('active'))renderCRM();}
function requirePw(callback){
  pwCallback=callback;
  document.getElementById('pwInput').value='';
  document.getElementById('pwError').style.display='none';
  openModal('pwModal');
}
function checkPw(){
  if(document.getElementById('pwInput').value===EDIT_PW){
    closeModal('pwModal');
    if(pwCallback)pwCallback();pwCallback=null;
  } else {
    document.getElementById('pwError').style.display='block';
  }
}

/* ═══════════════════════════════════════
   LIBERADOS
   ═══════════════════════════════════════ */
document.getElementById('lFechaLib').addEventListener('change',function(){
  const d=this.value;
  if(!d){document.getElementById('lFechaLim').value='';return;}
  const fd=new Date(d);fd.setDate(fd.getDate()+15);
  document.getElementById('lFechaLim').value=fd.toISOString().split('T')[0];
});

function agregarLiberado(){
  const cid=document.getElementById('lCustId').value.trim();
  const flib=document.getElementById('lFechaLib').value;
  const folio=document.getElementById('lFolioLib').value.trim();
  const tel=document.getElementById('lTelefono').value.trim();
  if(!cid||!flib||!folio)return alert('Completa CustID, Fecha y Folio.');
  const flim=new Date(flib);flim.setDate(flim.getDate()+15);

  liberados.push({
    custId:cid,fechaLib:flib,folio,telefono:tel,
    fechaLimite:flim.toISOString().split('T')[0],
    compro:false,enTiempo:false,folioEmbarque:'',
    open:false,editing:false
  });
  save();badges();
  document.getElementById('lCustId').value='';
  document.getElementById('lFechaLib').value='';
  document.getElementById('lFolioLib').value='';
  document.getElementById('lTelefono').value='';
  document.getElementById('lFechaLim').value='';
  renderLiberados();
}

function renderLiberados(){
  const list=document.getElementById('libList');
  if(!liberados.length){list.innerHTML='<div class="crm-empty"><div class="icon">📋</div><div style="font-size:15px;font-weight:600;color:var(--t2)">Sin liberados</div></div>';return;}

  const now=new Date();now.setHours(0,0,0,0);

  list.innerHTML=liberados.map((lib,i)=>{
    const lim=new Date(lib.fechaLimite);lim.setHours(0,0,0,0);
    const diffMs=lim-now;
    const diasRest=Math.ceil(diffMs/(1000*60*60*24));
    const vencido=diasRest<0&&!lib.compro;

    let statusH='',timerH='',actionH='';
    if(lib.compro){
      const canalLbl=lib.canal==='en_linea'?'🌐 En línea':'🏪 En tienda';
      statusH=`<span class="status-chip entregado">✅ ${canalLbl}</span>`;
      timerH='<span class="timer-badge done">✓</span>';
      if(lib.enTiempo)statusH+=' <span class="new-badge">⭐ Nuevo</span>';
    } else if(vencido){
      statusH='<span class="status-chip cancelado">VENCIDO</span>';
      timerH='<span class="timer-badge overdue">✕</span>';
    } else {
      statusH='<span class="status-chip proceso">EN ESPERA</span>';
      timerH=`<span class="timer-badge ${diasRest<=3?'running':'delivery'}">${diasRest}d</span>`;
      actionH=`<span style="display:inline-flex;gap:4px;margin-left:6px">
        <button class="btn btn-success btn-xs" onclick="event.stopPropagation();comproEnLinea(${i})" title="Traslada a Seguimiento">🌐 En línea</button>
        <button class="btn btn-accent btn-xs" onclick="event.stopPropagation();comproEnTienda(${i})" title="Solo folio embarque">🏪 En tienda</button>
      </span>`;
    }

    let bodyH=`<div class="ig">
      <div class="ic"><div class="l">Fecha Liberación</div><div class="v">${lib.fechaLib}</div></div>
      <div class="ic"><div class="l">Fecha Límite</div><div class="v" style="color:var(--warn)">${lib.fechaLimite}</div></div>
      <div class="ic"><div class="l">Teléfono</div><div class="v">${lib.telefono||'—'}</div></div>
      ${lib.compro?`<div class="ic"><div class="l">Canal</div><div class="v">${lib.canal==='en_linea'?'🌐 En línea':'🏪 En tienda'}</div></div>`:''}
    </div>`;

    if(lib.compro&&lib.canal==='en_tienda'){
      if(lib.editing){
        bodyH+=`<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px;align-items:flex-end">
          <div style="flex:1;min-width:200px;display:flex;flex-direction:column;gap:5px">
            <label>Folio Embarque (VLX/VLC)</label>
            <input type="text" value="${esc(lib.folioEmbarque)}" placeholder="VLX o VLC" onblur="ufLib(${i},'folioEmbarque',this.value)" style="font-family:'JetBrains Mono',monospace;font-weight:600">
          </div>
          <button class="btn btn-accent btn-sm" onclick="liberados[${i}].editing=false;save();renderLiberados()">Guardar</button>
        </div>`;
      } else {
        bodyH+=`<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px;align-items:center">
          <div class="ic"><div class="l">Embarque</div><div class="v mono">${lib.folioEmbarque||'—'}</div></div>
          <button class="btn btn-outline btn-xs" onclick="event.stopPropagation();editLib(${i})">✎ Editar</button>
        </div>`;
      }
    } else if(lib.compro&&lib.canal==='en_linea'){
      bodyH+=`<div style="margin-top:10px;color:var(--accent);font-size:12px;font-weight:600">→ Trasladado a Registro para completar la orden</div>`;
    } else if(vencido){
      bodyH+=`<p style="color:var(--danger);font-size:12px;padding:8px 0">⚠ Venció el plazo de 15 días.</p>`;
    }

    if(!lib.compro&&!vencido){
      bodyH+=`<div style="margin-top:10px"><button class="btn btn-outline btn-xs" onclick="event.stopPropagation();editLibData(${i})">✎ Editar datos</button></div>`;
    }

    return`<div class="order-card${lib.open?' open':''}${vencido&&!lib.compro?' cancelled':''}" style="margin-bottom:12px">
      <div class="order-header" onclick="togLib(${i})">
        <span class="mono" style="font-weight:700;color:var(--blue);font-size:13px">${lib.folio}</span>
        <span style="font-weight:600">${lib.custId}</span>
        <span style="font-size:12px;color:var(--t3)">${lib.telefono||''}</span>
        <div class="meta">
          ${actionH}
          ${statusH}
          <div style="text-align:center">${timerH}<div class="timer-label">límite</div></div>
        </div>
      </div>
      <div class="order-body">${bodyH}</div>
    </div>`;
  }).join('');
}

function togLib(i){liberados[i].open=!liberados[i].open;renderLiberados();}

function comproEnTienda(i){
  const now=new Date();now.setHours(0,0,0,0);
  const lim=new Date(liberados[i].fechaLimite);lim.setHours(0,0,0,0);
  liberados[i].compro=true;
  liberados[i].canal='en_tienda';
  liberados[i].enTiempo=now<=lim;
  liberados[i].editing=true;
  liberados[i].open=true;
  save();badges();stats();renderLiberados();
}

function comproEnLinea(i){
  const now=new Date();now.setHours(0,0,0,0);
  const lim=new Date(liberados[i].fechaLimite);lim.setHours(0,0,0,0);
  liberados[i].compro=true;
  liberados[i].canal='en_linea';
  liberados[i].enTiempo=now<=lim;
  liberados[i].open=true;
  save();badges();stats();renderLiberados();

  // Pre-fill Registro tab with CUSTID and mark as new if in time
  resetForm();
  document.getElementById('rCliente').value=liberados[i].custId;
  if(liberados[i].enTiempo)document.getElementById('rNuevo').checked=true;
  go('registro');
}

function editLib(i){
  requirePw(()=>{liberados[i].editing=true;renderLiberados();});
}

function editLibData(i){
  requirePw(()=>{
    liberados[i].open=true;
    renderLiberados();
    // Replace the ig section with editable fields
    setTimeout(()=>{
      const cards=document.querySelectorAll('#libList .order-card');
      const card=cards[i];if(!card)return;
      const body=card.querySelector('.order-body');if(!body)return;
      body.innerHTML=`
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">
          <div style="flex:1;min-width:120px;display:flex;flex-direction:column;gap:5px"><label>CUSTID</label>
            <input type="text" value="${esc(liberados[i].custId)}" onblur="ufLib(${i},'custId',this.value)"></div>
          <div style="flex:1;min-width:140px;display:flex;flex-direction:column;gap:5px"><label>Fecha Liberación</label>
            <input type="date" value="${liberados[i].fechaLib}" onblur="ufLibDate(${i},this.value)"></div>
          <div style="flex:1;min-width:140px;display:flex;flex-direction:column;gap:5px"><label>Folio</label>
            <input type="text" value="${esc(liberados[i].folio)}" onblur="ufLib(${i},'folio',this.value)" style="font-family:'JetBrains Mono',monospace;font-weight:600"></div>
          <div style="flex:1;min-width:120px;display:flex;flex-direction:column;gap:5px"><label>Teléfono</label>
            <input type="text" value="${esc(liberados[i].telefono)}" onblur="ufLib(${i},'telefono',this.value)"></div>
        </div>
        <div style="margin-top:10px"><button class="btn btn-accent btn-sm" onclick="renderLiberados()">Listo</button></div>`;
    },50);
  });
}

function ufLib(i,field,val){liberados[i][field]=val;save();}
function ufLibDate(i,val){
  liberados[i].fechaLib=val;
  const fd=new Date(val);fd.setDate(fd.getDate()+15);
  liberados[i].fechaLimite=fd.toISOString().split('T')[0];
  save();
}

/* ═══════════════════════════════════════
   PRODUCTOS SUBIDOS
   ═══════════════════════════════════════ */
function agregarProducto(){
  const id=document.getElementById('pProdId').value.trim();
  const nombre=document.getElementById('pProdNombre').value.trim();
  const fecha=document.getElementById('pProdFecha').value;
  if(!id||!nombre)return alert('Completa ID y nombre del producto.');
  productos.push({id,nombre,fecha:fecha||new Date().toISOString().split('T')[0],enSitio:false});
  save();badges();
  document.getElementById('pProdId').value='';
  document.getElementById('pProdNombre').value='';
  document.getElementById('pProdFecha').value='';
  renderProductos();
}

function renderProductos(){
  const card=document.getElementById('prodListCard');
  const tbody=document.getElementById('prodListBody');
  if(!productos.length){card.style.display='none';prodStats();return;}
  card.style.display='block';

  tbody.innerHTML=productos.map((p,i)=>`<tr${p.enSitio?' style="background:var(--success-dim)"':''}>
    <td class="mono" style="font-weight:600">${p.id}</td>
    <td>${p.nombre}</td>
    <td>${p.fecha}</td>
    <td>
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;text-transform:none;letter-spacing:0;font-size:12px">
        <input type="checkbox" ${p.enSitio?'checked':''} onchange="togProdSitio(${i})" style="accent-color:var(--success);width:16px;height:16px">
        ${p.enSitio?'<span style="color:var(--success);font-weight:600">✓ En sitio</span>':'Pendiente'}
      </label>
    </td>
    <td><button class="btn btn-outline btn-xs" onclick="editProd(${i})">✎</button></td>
  </tr>`).join('');

  prodStats();
}

function togProdSitio(i){productos[i].enSitio=!productos[i].enSitio;save();badges();renderProductos();}

function editProd(i){
  requirePw(()=>{
    const tbody=document.getElementById('prodListBody');
    const row=tbody.children[i];if(!row)return;
    row.innerHTML=`
      <td><input type="text" value="${esc(productos[i].id)}" onblur="ufProd(${i},'id',this.value)" style="font-family:'JetBrains Mono',monospace;font-weight:600"></td>
      <td><input type="text" value="${esc(productos[i].nombre)}" onblur="ufProd(${i},'nombre',this.value)"></td>
      <td><input type="date" value="${productos[i].fecha}" onblur="ufProd(${i},'fecha',this.value)"></td>
      <td colspan="2"><button class="btn btn-accent btn-xs" onclick="renderProductos()">Guardar</button></td>`;
  });
}

function ufProd(i,field,val){productos[i][field]=val;save();}

function prodStats(){
  const enSitio=productos.filter(p=>p.enSitio).length;
  const pend=productos.filter(p=>!p.enSitio).length;
  document.getElementById('stProdSitio').textContent=enSitio;
  document.getElementById('stProdPend').textContent=pend;
  document.getElementById('stProdTotal').textContent=productos.length;
  const pct=Math.min(100,(enSitio/goalProducto)*100);
  document.getElementById('goalProdBar').style.width=pct+'%';
  document.getElementById('goalProdBar').className='progress-fill '+(pct>=100?'green':'accent');
  document.getElementById('goalProdLabel').textContent=goalProducto;
  document.getElementById('goalProdLabel2').textContent=goalProducto;
}

/* ═══════════════════════════════════════
   EXCEL XML — Multi-sheet export
   Folios as String type to prevent date parsing
   ═══════════════════════════════════════ */
function xc(v,type){
  // type: 's'=string, 'n'=number
  const t=type||'s';
  const val=String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  if(t==='n')return`<Cell><Data ss:Type="Number">${parseFloat(v)||0}</Data></Cell>`;
  return`<Cell><Data ss:Type="String">${val}</Data></Cell>`;
}

function exportXLS(isBackup){
  const now=new Date();
  const ts=now.getFullYear()+String(now.getMonth()+1).padStart(2,'0')+String(now.getDate()).padStart(2,'0');

  let xml=`<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="hdr"><Font ss:Bold="1"/><Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/></Style></Styles>`;

  // ── SHEET 1: Seguimiento ──
  xml+=`<Worksheet ss:Name="Seguimiento"><Table>`;
  const sH=['Folio','CUSTID','Nuevo','Plaza','Vendedor','Bodega(s)','Productos','Sin IVA','Con IVA','IVA%','Cupón','Cód.Cupón','Desc.Cupón','Enganche$','Mét.Enganche','Resto$','Mét.Resto','Monedero','Estado','Confirmado','Verificado','Rec.Tercero','Nombre Tercero','Parentesco','Teléfono','INE OK','Tarj.Term.','Tarj.Titular','Tarj.Banco','Fecha Entrega','Entregado','Folio Entrega','Tiempo','Fecha Registro'];
  for(let i=1;i<=8;i++){sH.push('Letra'+i);sH.push('L'+i+' Fecha');sH.push('L'+i+' Tipo');}
  sH.push('Cancelado','Tipo Cancel.','Folio Reemp.');
  xml+='<Row ss:StyleID="hdr">'+sH.map(h=>xc(h)).join('')+'</Row>';
  orders.forEach(o=>{
    const pi=o.products.map(p=>p.id+'×'+(p.qty||1)).join('; ');
    const cp=o.cupon||{};const cn=o.cancelacion||{};
    xml+='<Row>'+[
      xc(o.folio),xc(o.cliente),xc(o.esNuevo?'Sí':'No'),xc(o.plaza),xc(o.vendedor),
      xc(o.bodegas.join(', ')),xc(pi),
      xc(o.totalSinIVA,'n'),xc(o.totalConIVA,'n'),xc(Math.round(o.ivaRate*100)+'%'),
      xc(cp.aplicado?'Sí':'No'),xc(cp.codigo||''),xc(cp.descripcion||''),
      xc(o.enganche.monto,'n'),xc(ML[o.enganche.metodo]||''),
      xc(o.resto.monto,'n'),xc(ML[o.resto.metodo]||''),xc(o.esMonedero?'Sí':'No'),
      xc(estado(o)),xc(o.confirmado===null?'Pendiente':o.confirmado?'Sí':'No'),
      xc(o.products.every(p=>p.verified)?'Sí':'No'),
      xc(o.recepcion.tercero?'Sí':'No'),xc(o.recepcion.nombre),xc(o.recepcion.parentesco),
      xc(o.recepcion.telefono||''),xc(o.recepcion.ineOk?'Sí':'No'),
      xc(o.tarjeta.terminacion),xc(o.tarjeta.titular),xc(o.tarjeta.banco||''),
      xc(o.fechaEntregaProg||''),xc(o.entregaRealizada?'Sí':'No'),
      xc(o.folioEntrega||''),xc(o.tiempoTotal||''),
      xc(new Date(o.arrivedAt).toLocaleDateString('es-MX'))
    ].join('');
    for(let i=0;i<8;i++){
      if(o.letras&&o.letras[i]){
        const l=o.letras[i];const ls=letraStatus(l);
        xml+=xc(l.pagado?'PAGADO':ls.txt)+xc(new Date(l.fecha).toLocaleDateString('es-MX'))+xc(l.obligatoria?'Obligatoria':'Opcional');
      } else { xml+=xc('-')+xc('-')+xc('-'); }
    }
    xml+=xc(o.cancelled?'Sí':'No')+xc(cn.tipo||'')+xc(cn.folioNuevo||'');
    xml+='</Row>';
  });
  xml+=`</Table></Worksheet>`;

  // ── SHEET 2: Letras (una fila por venta) ──
  const creditOrders=orders.filter(o=>o.letras&&o.letras.length&&!o.cancelled);
  xml+=`<Worksheet ss:Name="Letras"><Table>`;
  const lH=['Folio','CUSTID','Vendedor','Monto Resto'];
  for(let i=1;i<=8;i++)lH.push('Letra '+i+' Fecha','Letra '+i+' Estado','Letra '+i+' Pagado','Letra '+i+' Tipo');
  xml+='<Row ss:StyleID="hdr">'+lH.map(h=>xc(h)).join('')+'</Row>';
  creditOrders.forEach(o=>{
    xml+='<Row>'+[xc(o.folio),xc(o.cliente),xc(o.vendedor),xc(o.resto.monto,'n')].join('');
    for(let i=0;i<8;i++){
      if(o.letras[i]){
        const l=o.letras[i];const fd=new Date(l.fecha);const st=letraStatus(l);
        xml+=xc(fd.toLocaleDateString('es-MX'))+xc(st.txt)+xc(l.pagado?'Sí':'No')+xc(l.obligatoria?'Obligatoria':'Opcional');
      } else { xml+=xc('-')+xc('-')+xc('-')+xc('-'); }
    }
    xml+='</Row>';
  });
  xml+=`</Table></Worksheet>`;

  // ── SHEET 3: Liberados ──
  xml+=`<Worksheet ss:Name="Liberados"><Table>`;
  xml+='<Row ss:StyleID="hdr">'+['CUSTID','Folio Liberación','Teléfono','Fecha Liberación','Fecha Límite','Compró','Canal','En Tiempo','Cliente Nuevo','Folio Embarque','Estado'].map(h=>xc(h)).join('')+'</Row>';
  liberados.forEach(lib=>{
    const lim=new Date(lib.fechaLimite);const vencido=lim<now&&!lib.compro;
    const est=lib.compro?'COMPRÓ':vencido?'VENCIDO':'EN ESPERA';
    xml+='<Row>'+[
      xc(lib.custId),xc(lib.folio),xc(lib.telefono||''),xc(lib.fechaLib),xc(lib.fechaLimite),
      xc(lib.compro?'Sí':'No'),xc(lib.canal||''),xc(lib.enTiempo?'Sí':'No'),
      xc(lib.compro&&lib.enTiempo&&lib.canal==='en_tienda'&&lib.folioEmbarque?'Sí':'No'),
      xc(lib.folioEmbarque||''),xc(est)
    ].join('')+'</Row>';
  });
  xml+=`</Table></Worksheet>`;

  // ── SHEET 4: Productos ──
  xml+=`<Worksheet ss:Name="Productos"><Table>`;
  xml+='<Row ss:StyleID="hdr">'+['ID Producto','Nombre','Fecha Subida','En Sitio'].map(h=>xc(h)).join('')+'</Row>';
  productos.forEach(p=>{
    xml+='<Row>'+[xc(p.id),xc(p.nombre),xc(p.fecha),xc(p.enSitio?'Sí':'No')].join('')+'</Row>';
  });
  xml+=`</Table></Worksheet>`;

  xml+=`</Workbook>`;

  const blob=new Blob([xml],{type:'application/vnd.ms-excel;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download=isBackup?`respaldo_${ts}.xls`:`orderflow_${ts}.xls`;
  a.click();URL.revokeObjectURL(a.href);
}

/* ═══════════════════════════════════════
   REINICIAR TODO
   ═══════════════════════════════════════ */
function resetAll(){
  if(!confirm('¿Reiniciar todos los conteos? Se descargará el respaldo Excel antes de borrar.'))return;
  requirePw(()=>{
    exportXLS(true);
    orders=[];liberados=[];productos=[];fNum=parseInt(localStorage.getItem('of4n')||'1000');
    save();badges();
    if(document.getElementById('tab-crm').classList.contains('active'))renderCRM();
    if(document.getElementById('tab-letras').classList.contains('active'))renderLetras();
    if(document.getElementById('tab-liberados').classList.contains('active'))renderLiberados();
    if(document.getElementById('tab-productos').classList.contains('active'))renderProductos();
    stats();
    alert('Datos reiniciados. El respaldo se descargó.');
  });
}

/* ═══ INIT ═══ */
addProdRow();badges();recalcPay();renderProductos();
document.getElementById('goalLabel').textContent=fmt(goalVenta);
document.getElementById('goalNewLabel').textContent=goalNuevo;
document.getElementById('goalProdLabel').textContent=goalProducto;
document.getElementById('goalProdLabel2').textContent=goalProducto;
setInterval(()=>{if(document.getElementById('tab-crm').classList.contains('active'))renderCRM();},10000);

// Conectar Firebase (si SDK disponible)
initFirebase();
