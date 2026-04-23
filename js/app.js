(function () {
  'use strict';

  const T_INITIAL_MS = 2 * 60 * 60 * 1000;
  const T_DELIVERY_MS = 32 * 60 * 60 * 1000;

  const PAY_METHOD_LABELS = Object.freeze({
    tarjeta: '💳 Tarjeta',
    credito_quality: '📋 Crédito Quality',
    efectivo_casa: '💵 Efectivo en Casa',
    tarjeta_casa: '💳 Tarjeta en Casa',
  });

  const PAY_METHOD_LABELS_SHORT = Object.freeze({
    tarjeta: 'Tarjeta',
    credito_quality: 'Crédito Quality',
    efectivo_casa: 'Efectivo en Casa',
    tarjeta_casa: 'Tarjeta en Casa',
  });

  const firebaseConfig = Object.freeze({
    apiKey: 'AIzaSyAgBcDACIKlJ8BS4fSvrLYAcF1NUmddRGs',
    authDomain: 'crmventas-e563d.firebaseapp.com',
    databaseURL: 'https://crmventas-e563d-default-rtdb.firebaseio.com',
    projectId: 'crmventas-e563d',
    storageBucket: 'crmventas-e563d.firebasestorage.app',
    messagingSenderId: '109601744361',
    appId: '1:109601744361:web:652447a6f84b5516b99778',
  });

  const state = {
    orders: [],
    folioCounter: 5000,
    fbDb: null,
    skipPersist: false,
  };

  const dom = {};

  function nextFolio() {
    state.folioCounter += 1;
    return 'ORD-' + state.folioCounter;
  }

  function fmtMoney(n) {
    return '$' + Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2 });
  }

  function fmtMs(ms) {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    return h + 'h ' + String(m).padStart(2, '0') + 'm ' + String(ss).padStart(2, '0') + 's';
  }

  function getSimulatorTotal() {
    let t = 0;
    dom.sPt.querySelectorAll('tbody tr').forEach((tr) => {
      const inputs = tr.querySelectorAll('input');
      const qty = parseFloat(inputs[1] && inputs[1].value) || 0;
      const price = parseFloat(inputs[2] && inputs[2].value) || 0;
      t += qty * price;
    });
    return t;
  }

  function updateCrmBadge() {
    dom.crmBadge.textContent = String(state.orders.filter((o) => !o.cancelled).length);
  }

  function recalcSimulator() {
    dom.sTotal.textContent = fmtMoney(getSimulatorTotal());
    updatePaySummary();
  }

  function updatePaySummary() {
    const total = getSimulatorTotal();
    const eng = parseFloat(dom.sEnganche.value) || 0;
    const saldo = Math.max(0, total - eng);
    dom.sSaldo.value = fmtMoney(saldo);

    const met = dom.sMetodo.value;
    const metLbl = met ? PAY_METHOD_LABELS[met] : '📋 Crédito Quality (auto)';

    let h =
      '<div class="pay-row"><span class="k">Total del pedido</span><span class="vv">' +
      fmtMoney(total) +
      '</span></div>';
    if (eng > 0) {
      h +=
        '<div class="pay-row"><span class="k">(-) Enganche</span><span class="vv">' +
        fmtMoney(eng) +
        '</span></div>';
    }
    h +=
      '<div class="pay-row remaining"><span class="k">Saldo restante</span><span class="vv">' +
      fmtMoney(saldo) +
      '</span></div>';
    h +=
      '<div class="pay-row ' +
      (!met ? 'auto' : '') +
      '"><span class="k">Método del saldo</span><span class="vv">' +
      metLbl +
      '</span></div>';
    dom.paySummary.innerHTML = h;

    const tarjAmt = met === 'tarjeta' ? saldo : 0;
    dom.cardAlert.style.display = total > 0 && tarjAmt > total / 2 ? 'block' : 'none';
  }

  function productRowTemplate() {
    return (
      '<tr><td><input type="text" placeholder="Nombre del producto"></td>' +
      '<td><input type="number" min="1" value="1" class="js-recalc"></td>' +
      '<td><input type="number" min="0" step=".01" placeholder="0.00" class="js-recalc"></td>' +
      '<td><button type="button" class="rm js-rm-row" aria-label="Eliminar fila">✕</button></td></tr>'
    );
  }

  function addProductRow() {
    dom.sPt.querySelector('tbody').insertAdjacentHTML('beforeend', productRowTemplate());
  }

  function removeProductRow(btn) {
    const rows = dom.sPt.querySelectorAll('tbody tr');
    if (rows.length <= 1) return;
    btn.closest('tr').remove();
    recalcSimulator();
  }

  function resetSimulator() {
    dom.sFolio.value = nextFolio();
    dom.sVendedor.value = '';
    dom.sCliente.value = '';
    dom.sCiudad.value = 'CTM';
    dom.sEnganche.value = '';
    dom.sMetodo.value = '';
    dom.almCheckboxes.forEach((c) => {
      c.checked = false;
    });
    dom.sPt.querySelector('tbody').innerHTML = productRowTemplate();
    recalcSimulator();
  }

  function switchTab(tabId) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.getElementById('tab-' + tabId).classList.add('active');
    document.querySelectorAll('.tab-btn').forEach((b) => {
      if (b.dataset.tab === tabId) b.classList.add('active');
    });
    if (tabId === 'crm') renderCrm();
  }

  function submitOrder() {
    const cliente = dom.sCliente.value.trim();
    if (!cliente) {
      alert('Ingresa el nombre del cliente.');
      return;
    }

    const alms = [];
    dom.almCheckboxes.forEach((c) => {
      if (c.checked) alms.push(c.value);
    });

    const prods = [];
    dom.sPt.querySelectorAll('tbody tr').forEach((tr, i) => {
      const inp = tr.querySelectorAll('input');
      const nm = inp[0] && inp[0].value.trim();
      if (nm) {
        prods.push({
          name: nm,
          qty: parseInt(inp[1] && inp[1].value, 10) || 1,
          price: parseFloat(inp[2] && inp[2].value) || 0,
          almacen: alms.length ? alms[i % alms.length] : '—',
          verified: false,
        });
      }
    });

    if (!prods.length) {
      alert('Agrega al menos un producto.');
      return;
    }

    const total = getSimulatorTotal();
    const eng = parseFloat(dom.sEnganche.value) || 0;
    const saldo = Math.max(0, total - eng);
    const metRaw = dom.sMetodo.value;
    const met = metRaw || 'credito_quality';
    const vend = dom.sVendedor.value.trim();
    const ciudad = dom.sCiudad.value;
    const tarjAmt = met === 'tarjeta' ? saldo : 0;
    const needsCard = total > 0 && tarjAmt > total / 2;

    state.orders.push({
      folio: dom.sFolio.value,
      cliente,
      ciudad,
      vendedor: vend,
      origen: vend ? 'piso' : 'web',
      products: prods,
      total,
      enganche: eng,
      saldo,
      metodo: met,
      metodoLabel: PAY_METHOD_LABELS_SHORT[met],
      almacenes: alms,
      needsCard,
      arrivedAt: Date.now(),
      verifiedAt: null,
      confirmado: null,
      quienRecibe: '',
      fechaEntrega: '',
      recibeOtra: false,
      ineConfirmado: false,
      tarjetaTerm: '',
      tarjetaTit: '',
      entregaRealizada: false,
      folioEmbarque: '',
      cancelled: false,
      open: true,
    });

    updateCrmBadge();
    resetSimulator();
    switchTab('crm');
  }

  function timerBadge(o) {
    if (o.cancelled) return { cls: 'cancelled', txt: '✕', label: 'cancelado' };
    if (o.folioEmbarque) return { cls: 'done', txt: '✓ Listo', label: 'completado' };

    if (o.verifiedAt) {
      const elapsed = Date.now() - o.verifiedAt;
      const rem = T_DELIVERY_MS - elapsed;
      if (rem <= 0) return { cls: 'overdue', txt: '⚠ VENCIDO', label: 'entrega 32h' };
      return { cls: 'delivery', txt: '⏱ ' + fmtMs(rem), label: 'entrega 32h' };
    }

    const elapsed = Date.now() - o.arrivedAt;
    const rem = T_INITIAL_MS - elapsed;
    if (rem <= 0) return { cls: 'overdue', txt: '⚠ VENCIDO', label: 'verificación 2h' };
    return { cls: 'running', txt: '⏱ ' + fmtMs(rem), label: 'verificación 2h' };
  }

  function statusChipHtml(o) {
    if (o.cancelled) return '<span class="status-chip cancelado">CANCELADO</span>';
    if (o.folioEmbarque) return '<span class="status-chip entregado">✅ Completado</span>';
    if (o.verifiedAt) return '<span class="status-chip proceso">🚚 En Entrega</span>';
    if (o.confirmado) return '<span class="status-chip proceso">🔄 En Proceso</span>';
    return '<span class="status-chip esperando">⏳ Esperando</span>';
  }

  function escapeAttr(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;');
  }

  function renderCrm() {
    const list = dom.crmList;
    if (!state.orders.length) {
      list.innerHTML =
        '<div class="crm-empty"><div class="icon">📭</div>' +
        '<div style="font-size:15px;font-weight:600;color:var(--t2)">Sin pedidos aún</div>' +
        '<div style="margin-top:6px">Envía una orden desde el Simulador</div></div>';
      persistOrdersIfAllowed();
      return;
    }

    let html = '';
    state.orders.forEach((o, idx) => {
      if (o.cancelled) {
        html +=
          '<div class="order-card cancelled' +
          (o.open ? ' open' : '') +
          '" data-order-index="' +
          idx +
          '">' +
          '<div class="order-header js-toggle-order"><span class="folio">' +
          escapeAttr(o.folio) +
          '</span><span class="cliente">' +
          escapeAttr(o.cliente) +
          '</span><span class="city-tag">' +
          escapeAttr(o.ciudad) +
          '</span><div class="meta"><span class="status-chip cancelado">CANCELADO</span><span class="timer-badge cancelled">✕</span></div></div>' +
          '<div class="order-body"><p style="color:var(--danger);font-size:13px;padding:12px 0;">Pedido cancelado.</p></div></div>';
        return;
      }

      const allV = o.products.every((p) => p.verified);
      const tb = timerBadge(o);
      const sc = statusChipHtml(o);

      const vfyH = o.products
        .map(
          (p, pi) =>
            '<div class="vfy-item"><input type="checkbox" class="js-vfy-product" data-pi="' +
            pi +
            '" ' +
            (p.verified ? 'checked' : '') +
            ' ' +
            (o.confirmado == null ? 'disabled' : '') +
            '><span>' +
            escapeAttr(p.name) +
            ' ×' +
            p.qty +
            '</span><span class="alm">' +
            escapeAttr(p.almacen) +
            '</span></div>'
        )
        .join('');

      const s1 =
        o.confirmado === true
          ? 'completed'
          : o.confirmado === false
            ? 'completed'
            : 'active';
      const s2 = o.confirmado === true ? (allV ? 'completed' : 'active') : 'locked';
      const entOk = !!(o.quienRecibe && o.fechaEntrega);
      const s3 = allV && o.confirmado ? (entOk ? 'completed' : 'active') : 'locked';
      const cardDone = !!(o.tarjetaTerm && o.tarjetaTit);
      const s4c = o.needsCard
        ? o.confirmado && allV && entOk
          ? cardDone
            ? 'completed'
            : 'active'
          : 'locked'
        : 'skip';
      const cardOk = o.needsCard ? cardDone : true;
      const prevAll = !!(o.confirmado && allV && entOk && cardOk);
      const ineOk = o.recibeOtra ? o.ineConfirmado : true;
      const s5 = prevAll ? (o.entregaRealizada ? 'completed' : 'active') : 'locked';
      const s6 = o.entregaRealizada ? (o.folioEmbarque ? 'completed' : 'active') : 'locked';

      const stepCardNumAfter3 = o.needsCard ? '5' : '4';
      const stepEmbNum = o.needsCard ? '6' : '5';

      const ineBlock = o.recibeOtra
        ? '<div class="ine-box" style="margin-bottom:8px">' +
          '⚠️ Recibe otra persona: <strong>' +
          escapeAttr(o.quienRecibe || '—') +
          '</strong> — Debe presentar INE.' +
          (o.ineConfirmado
            ? '<div style="margin-top:6px;color:var(--success);font-weight:600">✅ INE Verificada</div>'
            : '<button type="button" class="btn btn-warn btn-sm js-confirm-ine" style="margin-top:6px;width:100%" ' +
              (s5 === 'locked' ? 'disabled' : '') +
              '>🪪 Confirmó INE en Entrega</button>') +
          '</div>'
        : '';

      const canDeliver = prevAll && ineOk;

      html +=
        '<div class="order-card' +
        (o.open ? ' open' : '') +
        '" data-order-index="' +
        idx +
        '" id="oc-' +
        idx +
        '">' +
        '<div class="order-header js-toggle-order">' +
        '<span class="folio">' +
        escapeAttr(o.folio) +
        '</span>' +
        '<span class="cliente">' +
        escapeAttr(o.cliente) +
        '</span>' +
        '<span class="city-tag">' +
        escapeAttr(o.ciudad) +
        '</span>' +
        '<span class="origin-tag ' +
        escapeAttr(o.origen) +
        '">' +
        (o.origen === 'piso' ? '🏪 ' + escapeAttr(o.vendedor) : '🌐 Web') +
        '</span>' +
        '<div class="meta">' +
        sc +
        '<div style="text-align:center">' +
        '<span class="timer-badge ' +
        tb.cls +
        '">' +
        tb.txt +
        '</span>' +
        '<div class="timer-label">' +
        tb.label +
        '</div></div></div></div>' +
        '<div class="order-body">' +
        '<div class="ig">' +
        '<div class="ic"><div class="l">Total sin IVA</div><div class="v mono">' +
        fmtMoney(o.total) +
        '</div></div>' +
        '<div class="ic"><div class="l">Enganche</div><div class="v mono">' +
        fmtMoney(o.enganche) +
        '</div></div>' +
        '<div class="ic"><div class="l">Saldo → ' +
        escapeAttr(o.metodoLabel) +
        '</div><div class="v mono">' +
        fmtMoney(o.saldo) +
        '</div></div>' +
        '<div class="ic"><div class="l">Almacén(es)</div><div class="v">' +
        escapeAttr(o.almacenes.join(', ') || '—') +
        '</div></div>' +
        '<div class="ic"><div class="l">Origen</div><div class="v">' +
        (o.origen === 'piso' ? 'Piso — ' + escapeAttr(o.vendedor) : 'Web') +
        '</div></div>' +
        '<div class="ic"><div class="l">Verif. Tarjeta</div><div class="v">' +
        (o.needsCard ? '⚠️ Requerida' : 'No aplica') +
        '</div></div></div>' +
        '<div class="pipeline">' +
        '<div class="pipe-step ' +
        s1 +
        '"><div class="sn">Paso 1</div><div class="st">Confirmación</div><div class="sc">' +
        (o.confirmado === null
          ? '<p style="font-size:10px;color:var(--t3);margin-bottom:4px">Simula WhatsApp:</p><select class="js-confirm-select"><option value="">Esperando...</option><option value="si">✅ Sí, confirmo</option><option value="no">❌ No confirmo</option></select>'
          : o.confirmado
            ? '<span style="color:var(--success);font-weight:600">✅ Confirmado</span>'
            : '<span style="color:var(--danger);font-weight:600">❌ Rechazado</span>') +
        '</div></div>' +
        '<div class="pipe-step ' +
        s2 +
        '"><div class="sn">Paso 2</div><div class="st">Verificar Productos</div><div class="sc"><div class="vfy">' +
        vfyH +
        '</div>' +
        (allV && o.confirmado
          ? '<div style="margin-top:4px;color:var(--success);font-size:10px;font-weight:600">✓ Todos verificados — Timer 32h activado</div>'
          : '') +
        '</div></div>' +
        '<div class="pipe-step ' +
        s3 +
        '"><div class="sn">Paso 3</div><div class="st">Agendar Entrega</div><div class="sc">' +
        '<label style="font-size:9px">Quién recibe</label>' +
        '<input type="text" class="js-field" data-field="quienRecibe" value="' +
        escapeAttr(o.quienRecibe) +
        '" placeholder="Nombre" ' +
        (s3 === 'locked' ? 'disabled' : '') +
        '>' +
        '<div style="margin:8px 0 4px;display:flex;align-items:center;gap:6px;">' +
        '<input type="checkbox" class="js-recibe-otra" id="otra-' +
        idx +
        '" ' +
        (o.recibeOtra ? 'checked' : '') +
        ' ' +
        (s3 === 'locked' ? 'disabled' : '') +
        ' style="accent-color:var(--warn)">' +
        '<label for="otra-' +
        idx +
        '" style="font-size:10px;cursor:pointer;text-transform:none;letter-spacing:0">Recibe otra persona</label></div>' +
        (o.recibeOtra
          ? '<p style="font-size:9px;color:var(--warn);margin-bottom:4px">⚠ Se pedirá verificación de INE en el paso de entrega</p>'
          : '') +
        '<label style="font-size:9px;margin-top:6px;display:block">Fecha y hora entrega</label>' +
        '<input type="datetime-local" class="js-field" data-field="fechaEntrega" value="' +
        escapeAttr(o.fechaEntrega) +
        '" ' +
        (s3 === 'locked' ? 'disabled' : '') +
        '>' +
        '</div></div>';

      if (o.needsCard) {
        html +=
          '<div class="pipe-step ' +
          s4c +
          '"><div class="sn">Paso 4</div><div class="st">Verificar Tarjeta</div><div class="sc">' +
          '<p style="font-size:9px;color:var(--warn);margin-bottom:4px">⚠ &gt;50% del total en tarjeta</p>' +
          '<label style="font-size:9px">Terminación (4 díg.)</label>' +
          '<input type="text" class="js-field" data-field="tarjetaTerm" maxlength="4" value="' +
          escapeAttr(o.tarjetaTerm) +
          '" placeholder="0000" ' +
          (s4c === 'locked' ? 'disabled' : '') +
          '>' +
          '<label style="font-size:9px;margin-top:4px;display:block">Titular</label>' +
          '<input type="text" class="js-field" data-field="tarjetaTit" value="' +
          escapeAttr(o.tarjetaTit) +
          '" placeholder="Nombre del titular" ' +
          (s4c === 'locked' ? 'disabled' : '') +
          '>' +
          '</div></div>';
      }

      html +=
        '<div class="pipe-step ' +
        s5 +
        '"><div class="sn">Paso ' +
        stepCardNumAfter3 +
        '</div><div class="st">Entrega Realizada</div><div class="sc">' +
        ineBlock +
        (o.entregaRealizada
          ? '<span style="color:var(--success);font-weight:600">✅ Entregado</span>'
          : '<button type="button" class="btn btn-accent btn-sm js-marcar-entrega" style="width:100%;margin-top:4px" ' +
            (!canDeliver || s5 === 'locked' ? 'disabled' : '') +
            '>Marcar como Entregado</button>' +
            (prevAll && !ineOk
              ? '<p style="font-size:9px;color:var(--warn);margin-top:4px">⚠ Confirma INE antes de marcar entregado</p>'
              : '')) +
        '</div></div>' +
        '<div class="pipe-step ' +
        s6 +
        '"><div class="sn">Paso ' +
        stepEmbNum +
        '</div><div class="st">Folio Embarque</div><div class="sc">' +
        '<label style="font-size:9px">Folio (App de entregas)</label>' +
        '<input type="text" class="js-field" data-field="folioEmbarque" value="' +
        escapeAttr(o.folioEmbarque) +
        '" placeholder="EMB-XXXX" ' +
        (s6 === 'locked' ? 'disabled' : '') +
        '>' +
        (o.folioEmbarque
          ? '<div style="margin-top:4px;color:var(--success);font-size:10px;font-weight:600">✓ Proceso completado</div>'
          : '') +
        '</div></div></div>';

      if (!o.entregaRealizada) {
        html +=
          '<div class="cancel-bar"><button type="button" class="btn btn-danger btn-sm js-cancelar-pedido">✕ Cancelar Pedido</button><span style="font-size:11px;color:var(--t3)">Marca el pedido como cancelado</span></div>';
      }

      html += '</div></div>';
    });

    list.innerHTML = html;
    persistOrdersIfAllowed();
  }

  function persistOrdersIfAllowed() {
    if (state.skipPersist || !state.fbDb) return;
    state.fbDb
      .ref('orders_complete')
      .set({
        orders: state.orders,
        lastUpdate: new Date().toISOString(),
      })
      .catch((e) => {
        console.warn('Firebase: error al guardar (orders_complete)', e?.code || e?.name, e?.message || e);
      });
  }

  function toggleOrderOpen(index) {
    state.orders[index].open = !state.orders[index].open;
    renderCrm();
  }

  function confirmOrder(index, value) {
    if (!value) return;
    state.orders[index].confirmado = value === 'si';
    renderCrm();
  }

  function setProductVerified(orderIndex, productIndex, verified) {
    const o = state.orders[orderIndex];
    o.products[productIndex].verified = verified;
    const allNow = o.products.every((x) => x.verified);
    if (allNow && !o.verifiedAt) o.verifiedAt = Date.now();
    if (!allNow) o.verifiedAt = null;
    renderCrm();
  }

  function updateOrderField(orderIndex, field, value) {
    state.orders[orderIndex][field] = value;
    renderCrm();
  }

  function setRecibeOtra(orderIndex, checked) {
    const o = state.orders[orderIndex];
    o.recibeOtra = checked;
    o.ineConfirmado = false;
    renderCrm();
  }

  function confirmIne(orderIndex) {
    state.orders[orderIndex].ineConfirmado = true;
    renderCrm();
  }

  function marcarEntrega(orderIndex) {
    state.orders[orderIndex].entregaRealizada = true;
    renderCrm();
  }

  function cancelarPedido(orderIndex) {
    const folio = state.orders[orderIndex].folio;
    if (!confirm('¿Cancelar el pedido ' + folio + '?')) return;
    state.orders[orderIndex].cancelled = true;
    updateCrmBadge();
    renderCrm();
  }

  function bindCrmListEvents() {
    dom.crmList.addEventListener('click', (e) => {
      const card = e.target.closest('[data-order-index]');
      if (!card) return;
      const idx = parseInt(card.dataset.orderIndex, 10);
      if (e.target.closest('.js-toggle-order') && !e.target.closest('select, input, button')) {
        toggleOrderOpen(idx);
        return;
      }
      if (e.target.closest('.js-confirm-ine')) {
        confirmIne(idx);
        return;
      }
      if (e.target.closest('.js-marcar-entrega')) {
        marcarEntrega(idx);
        return;
      }
      if (e.target.closest('.js-cancelar-pedido')) {
        cancelarPedido(idx);
      }
    });

    dom.crmList.addEventListener('change', (e) => {
      const card = e.target.closest('[data-order-index]');
      if (!card) return;
      const idx = parseInt(card.dataset.orderIndex, 10);

      if (e.target.classList.contains('js-confirm-select')) {
        confirmOrder(idx, e.target.value);
        return;
      }
      if (e.target.classList.contains('js-vfy-product')) {
        setProductVerified(idx, parseInt(e.target.dataset.pi, 10), e.target.checked);
        return;
      }
      if (e.target.classList.contains('js-recibe-otra')) {
        setRecibeOtra(idx, e.target.checked);
      }
    });

    dom.crmList.addEventListener(
      'change',
      (e) => {
        const el = e.target;
        if (!el.classList || !el.classList.contains('js-field')) return;
        const card = el.closest('[data-order-index]');
        if (!card) return;
        const idx = parseInt(card.dataset.orderIndex, 10);
        updateOrderField(idx, el.dataset.field, el.value);
      },
      true
    );
  }

  function initFirebase() {
    setTimeout(() => {
      try {
        if (typeof firebase === 'undefined' || !firebase.initializeApp) return;
        if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
        state.fbDb = firebase.database();
        state.fbDb.ref('orders_complete/orders').on('value', (snapshot) => {
          const fbOrders = snapshot.val();
          if (fbOrders && Array.isArray(fbOrders) && fbOrders.length > 0) {
            state.skipPersist = true;
            state.orders = fbOrders;
            updateCrmBadge();
            renderCrm();
            state.skipPersist = false;
          }
        });
        console.log('Firebase conectado');
      } catch (err) {
        console.error('Error Firebase:', err);
      }
    }, 1000);
  }

  function cacheDom() {
    dom.clk = document.getElementById('clk');
    dom.crmBadge = document.getElementById('crmBadge');
    dom.tabCrm = document.getElementById('tab-crm');
    dom.crmList = document.getElementById('crmList');
    dom.sFolio = document.getElementById('s_folio');
    dom.sCiudad = document.getElementById('s_ciudad');
    dom.sVendedor = document.getElementById('s_vendedor');
    dom.sCliente = document.getElementById('s_cliente');
    dom.sPt = document.getElementById('s_pt');
    dom.sTotal = document.getElementById('s_total');
    dom.sEnganche = document.getElementById('s_enganche');
    dom.sSaldo = document.getElementById('s_saldo');
    dom.sMetodo = document.getElementById('s_metodo');
    dom.paySummary = document.getElementById('paySummary');
    dom.cardAlert = document.getElementById('cardAlert');
    dom.almCheckboxes = document.querySelectorAll('.alm-g input[type="checkbox"]');
  }

  function bindSimulatorEvents() {
    document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    dom.sPt.addEventListener('input', (e) => {
      if (e.target.classList.contains('js-recalc')) recalcSimulator();
    });

    dom.sPt.addEventListener('click', (e) => {
      const rm = e.target.closest('.js-rm-row');
      if (rm) removeProductRow(rm);
    });

    document.getElementById('btnAddProduct').addEventListener('click', addProductRow);
    document.getElementById('btnResetCompra').addEventListener('click', resetSimulator);
    document.getElementById('btnEnviar').addEventListener('click', submitOrder);

    dom.sEnganche.addEventListener('input', updatePaySummary);
    dom.sMetodo.addEventListener('change', updatePaySummary);
  }

  function startClock() {
    setInterval(() => {
      dom.clk.textContent = new Date().toLocaleTimeString('es-MX');
    }, 1000);
  }

  function startCrmRefreshTimer() {
    setInterval(() => {
      if (dom.tabCrm.classList.contains('active')) renderCrm();
    }, 5000);
  }

  function init() {
    cacheDom();
    bindSimulatorEvents();
    bindCrmListEvents();
    dom.sFolio.value = nextFolio();
    recalcSimulator();
    startClock();
    startCrmRefreshTimer();
    window.addEventListener('load', initFirebase);
  }

  init();
})();
