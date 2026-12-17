/**
 * Multi-Source Smart Parser: BIMA, KPRO, XPRO
 * Uniform object keys per source to avoid PostgREST PGRST102.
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
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date && !isNaN(val)) return val.toISOString();
  if (typeof val === 'number') {
    // Handle YYYYMMDD numeric dates safely (e.g. 20261217)
    if (val >= 19000101 && val <= 21001231 && Number.isInteger(val)) {
      const s = String(val);
      const d = new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)), 0, 0, 0);
      return isNaN(d) ? null : d.toISOString();
    }
    const d = XLSX.SSF.parse_date_code(val);
    if (d) return new Date(d.y, d.m - 1, d.d, d.H || 0, d.M || 0, d.S || 0).toISOString();
  }
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{8}(?:\.0+)?$/.test(s)) {
    const clean = s.slice(0, 8);
    const d = new Date(Number(clean.slice(0, 4)), Number(clean.slice(4, 6)) - 1, Number(clean.slice(6, 8)), 0, 0, 0);
    return isNaN(d) ? null : d.toISOString();
  }
  const parsed = new Date(s.replace(' ', 'T'));
  return isNaN(parsed) ? null : parsed.toISOString();
}

function parseXproPsDate(rawTglPs, rawLastUpdated) {
  if (rawTglPs === null || rawTglPs === undefined || String(rawTglPs).trim() === '') return null;
  const s = String(rawTglPs).replace(/\.0+$/, '').trim();
  const lastIso = toIsoDate(rawLastUpdated);

  if (/^(\d{4})(\d{2})(\d{2})$/.test(s)) {
    const y = s.slice(0, 4);
    const m = s.slice(4, 6);
    const d = s.slice(6, 8);
    const ymd = `${y}-${m}-${d}`;
    // Preserve HH:mm:ss from LAST_UPDATED_DATE when it falls on the exact same date
    if (lastIso) {
      const ld = new Date(lastIso);
      if (!isNaN(ld)) {
        const lYmd = `${ld.getFullYear()}-${String(ld.getMonth() + 1).padStart(2, '0')}-${String(ld.getDate()).padStart(2, '0')}`;
        if (lYmd === ymd) return lastIso;
      }
    }
    const fallback = new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0);
    return isNaN(fallback) ? null : fallback.toISOString();
  }
  return toIsoDate(rawTglPs) || lastIso;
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

// KPRO: Tambah status_kpro (STATUS) & status_date_kpro (STATUSDATE) untuk backup saat kuota BIMA 5x/hari habis
function parseKproRows(rows) {
  const map = new Map();
  rows.forEach(r => {
    const scNorm = normalizeSC(r['SCORDERNO']);
    if (!scNorm) return;
    const memo = compressMemo(r['ENGINEERMEMO']);
    const rawStatus = cleanStr(r['STATUS']);
    map.set(scNorm, {
      sc_normalized: scNorm,
      odp_system: cleanStr(r['ODP_NAME']),
      package_name: cleanStr(r['PACKAGE_NAME']),
      kpro_error_code: cleanStr(r['ERRORCODE_AKHIR']),
      kpro_suberror_code: cleanStr(r['SUBERRORCODE_AKHIR']),
      engineer_memo_short: memo.short,
      engineer_memo_full: memo.full,
      crm_order_type: cleanStr(r['CRMORDERTYPE']),
      ps_date_kpro: toIsoDate(r['COMP_DATE_TESTING_BROADBAND']),
      status_kpro: rawStatus ? rawStatus.toUpperCase() : null,
      status_date_kpro: toIsoDate(r['STATUSDATE'])
    });
  });
  return Array.from(map.values());
}

// XPRO Baru (format report_report_DDMMYYYY — 60 kolom):
// Membaca STATUS_BIMA, KELOMPOK_STATUS, TGL_PS (YYYYMMDD), LAST_UPDATED_DATE,
// SUBERRORCODE_WOA, ENGINEERMEMO_WOA, LOC_ID, PACKAGE_NAME, ISI_COMMENT.
function parseXproRows(rows) {
  const map = new Map();
  rows.forEach(r => {
    const rawId = String(r['ORDER_ID'] || '').replace(/\.0$/, '').trim();
    if (!rawId) return;
    const scNorm = rawId.toUpperCase().startsWith('SC') ? rawId.toUpperCase() : 'SC' + rawId;

    const rawStatusBima = cleanStr(r['STATUS_BIMA']);
    const kelompokStatus = cleanStr(r['KELOMPOK_STATUS']);
    const comment = cleanStr(r['ISI_COMMENT']);
    const xproMemo = cleanStr(r['ENGINEERMEMO_WOA']);
    const pkg = cleanStr(r['PACKAGE_NAME']);
    const groupPaket = cleanStr(r['GROUP_PAKET']);
    const effectivePkg = pkg || (groupPaket && groupPaket.toUpperCase() !== 'OTHER' ? groupPaket : null);

    map.set(scNorm, {
      sc_normalized: scNorm,
      odp_system: cleanStr(r['LOC_ID']),
      package_name: effectivePkg,
      xpro_comment: comment ? comment.slice(0, 600) : null,
      status_xpro: rawStatusBima ? rawStatusBima.toUpperCase() : null,
      xpro_kelompok_status: kelompokStatus ? kelompokStatus.toUpperCase() : null,
      ps_date_xpro: parseXproPsDate(r['TGL_PS'], r['LAST_UPDATED_DATE']),
      last_updated_xpro: toIsoDate(r['LAST_UPDATED_DATE']),
      xpro_suberror: cleanStr(r['SUBERRORCODE_WOA']),
      xpro_memo: xproMemo ? xproMemo.slice(0, 600) : null
    });
  });
  return Array.from(map.values());
}
