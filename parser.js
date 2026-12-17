/**
 * Multi-Source Smart Parser: BIMA, KPRO, XPRO
 * Fixed: Semua object dalam batch KPRO/XPRO/BIMA memiliki key yang 100% seragam
 * untuk mencegah error PostgREST PGRST102 ("All object keys must match").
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

function cleanStr(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s === '' ? null : s;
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
    const crmType = cleanStr(r['CRM Order Type']);
    const prodName = inferProductName(r['Product Name'], scNorm);
    const serviceNo = r['Service No.'] != null ? String(r['Service No.']).replace(/\.0$/, '').trim() : '';

    if (!orderMap.has(scNorm)) {
      orderMap.set(scNorm, {
        sc_normalized: scNorm,
        sc_raw_bima: rawSc,
        secondary_ref: secondaryRef,
        customer_name: cust || null,
        service_no: serviceNo || null,
        workzone: cleanStr(r['Workzone']),
        product_name: prodName || null,
        crm_order_type: crmType,
        raw_status: rawStatus || null,
        status_mapped: mappedStatus,
        date_created: toIsoDate(r['Date Created']),
        booking_date: toIsoDate(r['Booking Date']),
        status_date: toIsoDate(r['Status Date'])
      });
    } else {
      const existing = orderMap.get(scNorm);
      if (secondaryRef && !existing.secondary_ref) existing.secondary_ref = secondaryRef;
      if (!existing.crm_order_type && crmType) existing.crm_order_type = crmType;
      if (!existing.booking_date && r['Booking Date']) existing.booking_date = toIsoDate(r['Booking Date']);
      const rowStatusDate = toIsoDate(r['Status Date']);
      if (rowStatusDate && (!existing.status_date || rowStatusDate > existing.status_date)) {
        existing.status_date = rowStatusDate;
      }
      if (existing.status_mapped === 'PS' && mappedStatus !== 'PS') {
        existing.status_mapped = mappedStatus;
        existing.raw_status = rawStatus;
      }
    }

    if (woNum) {
      woMap.set(woNum, {
        wo_number: woNum,
        sc_normalized: scNorm,
        description: cleanStr(r['Description']) || '-',
        wo_status: mappedStatus
      });
    }
  });

  return {
    orders: Array.from(orderMap.values()),
    workorders: Array.from(woMap.values())
  };
}

// FIXED: Key seragam pada seluruh baris KPRO agar tidak memicu PGRST102
function parseKproRows(rows) {
  const map = new Map();
  rows.forEach(r => {
    const scNorm = normalizeSC(r['SCORDERNO']);
    if (!scNorm) return;
    const memo = compressMemo(r['ENGINEERMEMO']);
    map.set(scNorm, {
      sc_normalized: scNorm,
      odp_system: cleanStr(r['ODP_NAME']),
      package_name: cleanStr(r['PACKAGE_NAME']),
      kpro_error_code: cleanStr(r['ERRORCODE_AKHIR']),
      kpro_suberror_code: cleanStr(r['SUBERRORCODE_AKHIR']),
      engineer_memo_short: memo.short,
      engineer_memo_full: memo.full,
      crm_order_type: cleanStr(r['CRMORDERTYPE']),
      ps_date_kpro: toIsoDate(r['COMP_DATE_TESTING_BROADBAND'])
    });
  });
  return Array.from(map.values());
}

// FIXED: Key seragam pada seluruh baris XPRO agar tidak memicu PGRST102
function parseXproRows(rows) {
  const map = new Map();
  rows.forEach(r => {
    const rawId = String(r['ORDER_ID'] || '').replace(/\.0$/, '').trim();
    if (!rawId) return;
    const scNorm = rawId.toUpperCase().startsWith('SC') ? rawId.toUpperCase() : 'SC' + rawId;
    const comment = cleanStr(r['ISI_COMMENT']);
    map.set(scNorm, {
      sc_normalized: scNorm,
      odp_system: cleanStr(r['LOC_ID']),
      package_name: cleanStr(r['PACKAGE_NAME']),
      xpro_comment: comment ? comment.slice(0, 600) : null
    });
  });
  return Array.from(map.values());
}
