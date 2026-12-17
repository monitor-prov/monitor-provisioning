/**
 * Multi-Source Smart Parser: BIMA, KPRO, XPRO
 */

const STATUS_MAP = {
  'COMPWORK': 'PS',
  'COMPLETE': 'PS',
  'STARTWORK': 'OPEN',
  'CANCLWORK': 'CANCELED',
  'WAPPR': 'BELUM PI',
  'WORKFAIL': 'KENDALA',
  'VALSTART': 'OPEN',
  'CONTWORK': 'OPEN'
};

function normalizeSC(raw) {
  if (!raw) return '';
  const s = String(raw).trim();

  const telkomMatch = s.match(/(?:^|-)((?:DO|MO|AO|PDA)[A-Za-z0-9]+)(?:_|~|$)/i);
  if (telkomMatch) return telkomMatch[1];

  const scMatch = s.match(/^(SC\d+)/i);
  if (scMatch) return scMatch[1].toUpperCase();

  const tifMatch = s.match(/^(TIF\d+)/i);
  if (tifMatch) return tifMatch[1].toUpperCase();

  const dashNumMatch = s.match(/^(\d+-\d+)/);
  if (dashNumMatch) return dashNumMatch[1];

  const sfMatch = s.match(/^([A-Za-z0-9]{15,18})_/);
  if (sfMatch) return sfMatch[1];

  return s.split(/[_~]/)[0].trim();
}

function inferProductName(productName, scNorm) {
  if (productName && String(productName).trim() !== '') return String(productName).trim();
  const u = (scNorm || '').toUpperCase();
  if (/^(MO|DO|AO|PDA)/.test(u)) return 'INDIHOME';
  if (u.startsWith('SC')) return 'HSI';
  if (u.startsWith('TIF')) return 'Vula/Bitstream';
  return '';
}

function compressMemo(rawMemo) {
  if (!rawMemo) return { short: null, full: null };
  const cleaned = String(rawMemo).replace(/\s+/g, ' ').trim();
  if (!cleaned) return { short: null, full: null };
  const parts = cleaned.split('_');
  const core = parts.length >= 3 ? parts.slice(2).join('_').trim() : cleaned;
  const shortText = core.length > 90 ? core.slice(0, 87) + '...' : core;
  return { short: shortText, full: cleaned.slice(0, 600) };
}

function toIsoDate(val) {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val)) return val.toISOString();
  if (typeof val === 'number') {
    const d = XLSX.SSF.parse_date_code(val);
    if (d) return new Date(d.y, d.m - 1, d.d, d.H || 0, d.M || 0, d.S || 0).toISOString();
  }
  const parsed = new Date(String(val).replace(' ', 'T'));
  return isNaN(parsed) ? null : parsed.toISOString();
}

function detectSourceType(headers) {
  const h = new Set(headers.map(x => String(x).trim()));
  if (h.has('SC Order No/Track ID/CSRM No') && h.has('Workorder')) return 'BIMA';
  if (h.has('SCORDERNO') && h.has('ODP_NAME')) return 'KPRO';
  if (h.has('ORDER_ID') && h.has('LOC_ID')) return 'XPRO';
  return 'UNKNOWN';
}

function parseBimaRows(rows) {
  const custToPrimarySC = new Map();
  rows.forEach(r => {
    const rawSc = String(r['SC Order No/Track ID/CSRM No'] || '').trim();
    const cust = String(r['Customer Name'] || '').trim().toUpperCase();
    if (!rawSc || !cust) return;
    if (!/^(MYDB-|MYIA-)/i.test(rawSc)) {
      custToPrimarySC.set(cust, normalizeSC(rawSc));
    }
  });

  const orderMap = new Map();
  const woMap = new Map();

  rows.forEach(r => {
    const rawSc = String(r['SC Order No/Track ID/CSRM No'] || '').trim();
    const woNum = String(r['Workorder'] || '').trim();
    if (!rawSc) return;

    const cust = String(r['Customer Name'] || '').trim();
    const custKey = cust.toUpperCase();
    let scNorm = normalizeSC(rawSc);
    let secondaryRef = null;

    if (/^(MYDB-|MYIA-)/i.test(rawSc) && custKey && custToPrimarySC.has(custKey)) {
      secondaryRef = scNorm;
      scNorm = custToPrimarySC.get(custKey);
    }

    const rawStatus = String(r['Status'] || '').trim().toUpperCase();
    const mappedStatus = STATUS_MAP[rawStatus] || rawStatus || 'OPEN';
    const crmType = String(r['CRM Order Type'] || '').trim();
    const prodName = inferProductName(r['Product Name'], scNorm);
    const serviceNo = r['Service No.'] != null ? String(r['Service No.']).replace(/\.0$/, '') : '';

    if (!orderMap.has(scNorm)) {
      orderMap.set(scNorm, {
        sc_normalized: scNorm,
        sc_raw_bima: rawSc,
        secondary_ref: secondaryRef,
        customer_name: cust || null,
        service_no: serviceNo || null,
        workzone: String(r['Workzone'] || '').trim() || null,
        product_name: prodName || null,
        crm_order_type: crmType || null,
        raw_status: rawStatus || null,
        status_mapped: mappedStatus,
        date_created: toIsoDate(r['Date Created']),
        booking_date: toIsoDate(r['Booking Date'])
      });
    } else {
      const existing = orderMap.get(scNorm);
      if (secondaryRef && !existing.secondary_ref) existing.secondary_ref = secondaryRef;
      if (!existing.crm_order_type && crmType) existing.crm_order_type = crmType;
      if (!existing.booking_date && r['Booking Date']) existing.booking_date = toIsoDate(r['Booking Date']);
      if (existing.status_mapped === 'PS' && mappedStatus !== 'PS') {
        existing.status_mapped = mappedStatus;
        existing.raw_status = rawStatus;
      }
    }

    if (woNum) {
      woMap.set(woNum, {
        wo_number: woNum,
        sc_normalized: scNorm,
        description: String(r['Description'] || '').trim() || '-',
        wo_status: mappedStatus
      });
    }
  });

  return {
    orders: Array.from(orderMap.values()),
    workorders: Array.from(woMap.values())
  };
}

function parseKproRows(rows) {
  const map = new Map();
  rows.forEach(r => {
    const scNorm = normalizeSC(r['SCORDERNO']);
    if (!scNorm) return;
    const memo = compressMemo(r['ENGINEERMEMO']);
    const payload = { sc_normalized: scNorm };
    if (r['ODP_NAME']) payload.odp_system = String(r['ODP_NAME']).trim();
    if (r['PACKAGE_NAME']) payload.package_name = String(r['PACKAGE_NAME']).trim();
    if (r['ERRORCODE_AKHIR']) payload.kpro_error_code = String(r['ERRORCODE_AKHIR']).trim();
    if (r['SUBERRORCODE_AKHIR']) payload.kpro_suberror_code = String(r['SUBERRORCODE_AKHIR']).trim();
    if (memo.short) {
      payload.engineer_memo_short = memo.short;
      payload.engineer_memo_full = memo.full;
    }
    if (r['CRMORDERTYPE']) payload.crm_order_type = String(r['CRMORDERTYPE']).trim();
    map.set(scNorm, payload);
  });
  return Array.from(map.values());
}

function parseXproRows(rows) {
  const map = new Map();
  rows.forEach(r => {
    const rawId = String(r['ORDER_ID'] || '').replace(/\.0$/, '').trim();
    if (!rawId) return;
    const scNorm = rawId.toUpperCase().startsWith('SC') ? rawId.toUpperCase() : 'SC' + rawId;
    const payload = { sc_normalized: scNorm };
    if (r['LOC_ID']) payload.odp_system = String(r['LOC_ID']).trim();
    if (r['PACKAGE_NAME']) payload.package_name = String(r['PACKAGE_NAME']).trim();
    if (r['ISI_COMMENT']) payload.xpro_comment = String(r['ISI_COMMENT']).trim().slice(0, 600);
    if (r['TYPE_TRANS'] && String(r['TYPE_TRANS']).toUpperCase().includes('NEW')) {
      payload.crm_order_type = 'New Install';
    }
    map.set(scNorm, payload);
  });
  return Array.from(map.values());
}
