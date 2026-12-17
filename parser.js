/**
 * Multi-Source Smart Parser: BIMA, KPRO, XPRO — 4 Service Area (19 STO)
 * - SA BREBES     : BRB, BKA, BMU, KTM, TTL
 * - SA TEGAL      : ADW, BLU, SLW, TEG, MGN
 * - SA PEKALONGAN : PKL, BTG, SBA, BDY
 * - SA PEMALANG   : KDW, KJE, PML, RDD, CMA
 * - Booking Date HSI diambil dari kolom TANGGAL_MANJA (bukan TGL_MANJA yang bisa berisi 1970-01-01)
 * - Mendukung fallback status KPRO (STATUS) & XPRO (STATUS_BIMA / KELOMPOK_STATUS)
 * - Menyimpan raw wo_status murni (tanpa fallback ke status ter-normalisasi OPEN/PS/dll.)
 * - Status global BIMA multi-WO dihitung berdasarkan status terbanyak (majority rule)
 * - Jika salah satu WO ber-description "Delivery_Orbit", product_name diset ke 'ORBIT'
 * - Menghapus label dummy "KPRO Order" / "XPRO Order" pada description WO
 * - Mendukung insert sementara order baru dari KPRO & XPRO dengan object keys seragam
 */

const VALID_SA_STOS = new Set([
  'BRB', 'BKA', 'BMU', 'KTM', 'TTL',       // SA BREBES
  'ADW', 'BLU', 'SLW', 'TEG', 'MGN',       // SA TEGAL
  'PKL', 'BTG', 'SBA', 'BDY',              // SA PEKALONGAN
  'KDW', 'KJE', 'PML', 'RDD', 'CMA'        // SA PEMALANG
]);

const STATUS_MAP = {
  'COMPWORK': 'PS',
  'COMPLETE': 'PS',
  'STARTWORK': 'OPEN',
  'CANCLWORK': 'CANCELED',
  'WAPPR': 'BELUM PI',
  'WORKFAIL': 'KENDALA',
  'VALSTART': 'OPEN',
  'CONTWORK': 'OPEN',
  'ACTCOMP': 'OPEN'
};

const XPRO_KELOMPOK_MAP = {
  'PS': 'PS',
  'REJECT_FCC': 'CANCELED',
  'CANCEL': 'CANCELED',
  'REVOKE': 'CANCELED',
  'FO_WFM': 'KENDALA',
  'PI': 'OPEN',
  'PRE_PI': 'BELUM PI',
  'SURVEY_NEW_MANJA': 'BELUM PI',
  'UNSC': 'BELUM PI',
  'INPROGRESS_SC': 'BELUM PI'
};

const XPRO_TYPE_TRANS_MAP = {
  'NEW SALES': 'New Install',
  'MODIFICATION': 'MODIFY',
  'PDA': 'MIGRATE',
  'DO': 'DISCONNECT',
  'SO': 'Suspend',
  'RO': 'Resume'
};

function isValidSaSto(sto) {
  const s = String(sto || '').trim().toUpperCase();
  return VALID_SA_STOS.has(s);
}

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
  if (val instanceof Date && !isNaN(val)) {
    if (val.getFullYear() < 2000) return null; // Buang epoch garbage (mis. 1970-01-01)
    return val.toISOString();
  }
  if (typeof val === 'number') {
    if (val >= 20000101 && val <= 21001231 && Number.isInteger(val)) {
      const s = String(val);
      const d = new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)), 0, 0, 0);
      return isNaN(d) ? null : d.toISOString();
    }
    const d = XLSX.SSF.parse_date_code(val);
    if (d && d.y >= 2000) return new Date(d.y, d.m - 1, d.d, d.H || 0, d.M || 0, d.S || 0).toISOString();
    return null;
  }
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{8}(?:\.0+)?$/.test(s)) {
    const clean = s.slice(0, 8);
    const y = Number(clean.slice(0, 4));
    if (y < 2000) return null;
    const d = new Date(y, Number(clean.slice(4, 6)) - 1, Number(clean.slice(6, 8)), 0, 0, 0);
    return isNaN(d) ? null : d.toISOString();
  }
  const parsed = new Date(s.replace(' ', 'T'));
  if (isNaN(parsed) || parsed.getFullYear() < 2000) return null;
  return parsed.toISOString();
}

function parseXproPsDate(rawTglPs, rawLastUpdated) {
  if (rawTglPs === null || rawTglPs === undefined || String(rawTglPs).trim() === '') return null;
  const s = String(rawTglPs).replace(/\.0+$/, '').trim();
  const lastIso = toIsoDate(rawLastUpdated);

  if (/^(\d{4})(\d{2})(\d{2})$/.test(s)) {
    const y = s.slice(0, 4);
    if (Number(y) < 2000) return null;
    const m = s.slice(4, 6);
    const d = s.slice(6, 8);
    const ymd = `${y}-${m}-${d}`;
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

function cleanNumStr(val) {
  if (val === null || val === undefined || val === '') return null;
  const s = String(val).replace(/\.0+$/, '').trim();
  return s === '' ? null : s;
}

function mapXproStatus(rawStatusBima, kelompokStatus) {
  const sb = rawStatusBima ? rawStatusBima.toUpperCase() : '';
  if (sb && STATUS_MAP[sb]) return STATUS_MAP[sb];
  const ks = kelompokStatus ? kelompokStatus.toUpperCase() : '';
  if (ks && XPRO_KELOMPOK_MAP[ks]) return XPRO_KELOMPOK_MAP[ks];
  return 'OPEN';
}

function detectSourceType(headers) {
  const h = new Set(headers.map(x => String(x).trim()));
  if (h.has('SC Order No/Track ID/CSRM No') && h.has('Workorder')) return 'BIMA';
  if (h.has('SCORDERNO') && h.has('ODP_NAME')) return 'KPRO';
  if (h.has('ORDER_ID') && h.has('LOC_ID')) return 'XPRO';
  return 'UNKNOWN';
}

const STATUS_TIE_PRIORITY = ['PS', 'OPEN', 'KENDALA', 'BELUM PI', 'CANCELED'];

function resolveMajorityOrderStatus(woEntries) {
  if (!woEntries || woEntries.length === 0) {
    return { status_mapped: 'OPEN', raw_status: null, status_date: null };
  }

  const bucket = new Map();
  let overallLatestDate = null;

  woEntries.forEach(entry => {
    const mapped = entry.mappedStatus || 'OPEN';
    if (entry.statusDate && (!overallLatestDate || entry.statusDate > overallLatestDate)) {
      overallLatestDate = entry.statusDate;
    }
    if (!bucket.has(mapped)) {
      bucket.set(mapped, { count: 0, latestDate: null, rawCounts: new Map(), latestRaw: null, latestRawDate: null });
    }
    const b = bucket.get(mapped);
    b.count++;
    if (entry.statusDate && (!b.latestDate || entry.statusDate > b.latestDate)) {
      b.latestDate = entry.statusDate;
    }
    if (entry.rawStatus) {
      b.rawCounts.set(entry.rawStatus, (b.rawCounts.get(entry.rawStatus) || 0) + 1);
      if (!b.latestRaw || (entry.statusDate && (!b.latestRawDate || entry.statusDate > b.latestRawDate))) {
        b.latestRaw = entry.rawStatus;
        b.latestRawDate = entry.statusDate;
      }
    }
  });

  const sorted = Array.from(bucket.entries()).sort((a, b) => {
    const [stA, infoA] = a;
    const [stB, infoB] = b;
    // 1. Jumlah WO terbanyak
    if (infoB.count !== infoA.count) return infoB.count - infoA.count;
    // 2. Jika seri, status dengan Status Date terbaru
    if (infoA.latestDate && infoB.latestDate && infoA.latestDate !== infoB.latestDate) {
      return infoB.latestDate.localeCompare(infoA.latestDate);
    }
    if (infoB.latestDate && !infoA.latestDate) return 1;
    if (infoA.latestDate && !infoB.latestDate) return -1;
    // 3. Fallback prioritas tetap
    const pA = STATUS_TIE_PRIORITY.indexOf(stA);
    const pB = STATUS_TIE_PRIORITY.indexOf(stB);
    return (pA === -1 ? 99 : pA) - (pB === -1 ? 99 : pB);
  });

  const [winnerStatus, winnerInfo] = sorted[0];
  let winnerRaw = winnerInfo.latestRaw || null;
  if (winnerInfo.rawCounts.size > 0) {
    const rawSorted = Array.from(winnerInfo.rawCounts.entries()).sort((a, b) => b[1] - a[1]);
    if (rawSorted.length === 1 || rawSorted[0][1] > rawSorted[1][1]) {
      winnerRaw = rawSorted[0][0];
    }
  }

  return {
    status_mapped: winnerStatus,
    raw_status: winnerRaw,
    status_date: winnerInfo.latestDate || overallLatestDate || null
  };
}

function parseBimaRows(rows, opts = { onlyValidSA: true }) {
  const onlyValidSA = opts ? (opts.onlyValidSA !== false && opts.onlyBts !== false) : true;
  const custToPrimarySC = new Map();
  let skippedOutside = 0;

  rows.forEach(r => {
    const rawSc = String(r['SC Order No/Track ID/CSRM No'] || '').trim();
    const cust = String(r['Customer Name'] || '').trim().toUpperCase();
    const wz = cleanStr(r['Workzone']);
    if (!rawSc || !cust) return;
    if (onlyValidSA && wz && !isValidSaSto(wz)) return;
    if (!/^(MYDB-|MYIA-)/i.test(rawSc)) {
      custToPrimarySC.set(cust, normalizeSC(rawSc));
    }
  });

  const orderMap = new Map();
  const woMap = new Map();
  const scWoBuckets = new Map(); // scNorm -> Map(woKey -> { rawStatus, mappedStatus, statusDate, description })

  rows.forEach((r, rowIdx) => {
    const rawSc = String(r['SC Order No/Track ID/CSRM No'] || '').trim();
    const woNum = String(r['Workorder'] || '').trim();
    if (!rawSc) return;

    const wz = cleanStr(r['Workzone']);
    if (onlyValidSA && !isValidSaSto(wz)) {
      skippedOutside++;
      return;
    }

    const cust = String(r['Customer Name'] || '').trim();
    const custKey = cust.toUpperCase();
    let scNorm = normalizeSC(rawSc);
    let secondaryRef = null;

    if (/^(MYDB-|MYIA-)/i.test(rawSc) && custKey && custToPrimarySC.has(custKey)) {
      secondaryRef = scNorm;
      scNorm = custToPrimarySC.get(custKey);
    }

    const rawStatus = cleanStr(r['Status']) ? cleanStr(r['Status']).toUpperCase() : null;
    const mappedStatus = rawStatus ? (STATUS_MAP[rawStatus] || rawStatus) : 'OPEN';
    const crmType = cleanStr(r['CRM Order Type']);
    const prodName = inferProductName(r['Product Name'], scNorm);
    const serviceNo = cleanNumStr(r['Service No.']);
    const woDesc = cleanStr(r['Description']) || '';
    const rowStatusDate = toIsoDate(r['Status Date']);
    const rowDateCreated = toIsoDate(r['Date Created']);
    const rowBookingDate = toIsoDate(r['Booking Date']);

    if (!orderMap.has(scNorm)) {
      orderMap.set(scNorm, {
        sc_normalized: scNorm,
        sc_raw_bima: rawSc,
        secondary_ref: secondaryRef,
        customer_name: cust || null,
        service_no: serviceNo,
        workzone: wz ? wz.toUpperCase() : null,
        product_name: prodName || null,
        crm_order_type: crmType,
        raw_status: rawStatus,
        status_mapped: mappedStatus,
        date_created: rowDateCreated,
        booking_date: rowBookingDate,
        status_date: rowStatusDate
      });
    } else {
      const existing = orderMap.get(scNorm);
      if (secondaryRef && !existing.secondary_ref) existing.secondary_ref = secondaryRef;
      if (!existing.customer_name && cust) existing.customer_name = cust;
      if (!existing.service_no && serviceNo) existing.service_no = serviceNo;
      if (!existing.product_name && prodName) existing.product_name = prodName;
      if (!existing.crm_order_type && crmType) existing.crm_order_type = crmType;
      if (!existing.date_created && rowDateCreated) existing.date_created = rowDateCreated;
      if (!existing.booking_date && rowBookingDate) existing.booking_date = rowBookingDate;
    }

    if (!scWoBuckets.has(scNorm)) scWoBuckets.set(scNorm, new Map());
    const bucket = scWoBuckets.get(scNorm);
    const woKey = woNum || `__row_${rowIdx}`;
    const prevEntry = bucket.get(woKey);
    if (!prevEntry || (rowStatusDate && (!prevEntry.statusDate || rowStatusDate >= prevEntry.statusDate))) {
      bucket.set(woKey, {
        rawStatus,
        mappedStatus,
        statusDate: rowStatusDate,
        description: woDesc || (prevEntry ? prevEntry.description : '')
      });
    }

    if (woNum) {
      const prevWo = woMap.get(woNum);
      if (!prevWo || !prevEntry || (rowStatusDate && (!prevEntry.statusDate || rowStatusDate >= prevEntry.statusDate))) {
        woMap.set(woNum, {
          wo_number: woNum,
          sc_normalized: scNorm,
          description: woDesc || (prevWo ? prevWo.description : ''),
          wo_status: rawStatus || (prevWo ? prevWo.wo_status : null) // status asli (COMPWORK, STARTWORK, CANCLWORK, WORKFAIL, VALSTART, dll.), bukan hasil normalisasi
        });
      }
    }
  });

  // Finalisasi status global per SC (majority rule) & deteksi produk ORBIT dari WO description
  orderMap.forEach((order, scNorm) => {
    const entries = scWoBuckets.has(scNorm) ? Array.from(scWoBuckets.get(scNorm).values()) : [];
    const maj = resolveMajorityOrderStatus(entries);
    order.status_mapped = maj.status_mapped;
    order.raw_status = maj.raw_status;
    order.status_date = maj.status_date;

    const hasOrbitWo = entries.some(e => String(e.description || '').toLowerCase().includes('delivery_orbit'));
    if (hasOrbitWo) {
      order.product_name = 'ORBIT';
    }
  });

  return {
    orders: Array.from(orderMap.values()),
    workorders: Array.from(woMap.values()),
    skippedOutside: skippedOutside
  };
}

function parseKproRows(rows, opts = { onlyValidSA: true }) {
  const onlyValidSA = opts ? (opts.onlyValidSA !== false && opts.onlyBts !== false) : true;
  const enrichMap = new Map();
  const insertMap = new Map();
  const woMap = new Map();
  let skippedOutside = 0;

  rows.forEach(r => {
    const rawSc = cleanStr(r['SCORDERNO']);
    const scNorm = normalizeSC(rawSc);
    if (!scNorm) return;

    const sto = cleanStr(r['STO']);
    if (onlyValidSA && !isValidSaSto(sto)) {
      skippedOutside++;
      return;
    }

    const memo = compressMemo(r['ENGINEERMEMO']);
    const rawStatus = cleanStr(r['STATUS']);
    const upperStatus = rawStatus ? rawStatus.toUpperCase() : null;
    const mappedStatus = upperStatus ? (STATUS_MAP[upperStatus] || 'OPEN') : 'OPEN';
    const psDateKpro = toIsoDate(r['COMP_DATE_TESTING_BROADBAND']);
    const statusDateKpro = toIsoDate(r['STATUSDATE']);
    const odp = cleanStr(r['ODP_NAME']);
    const pkg = cleanStr(r['PACKAGE_NAME']);
    const errCode = cleanStr(r['ERRORCODE_AKHIR']);
    const subErrCode = cleanStr(r['SUBERRORCODE_AKHIR']);

    enrichMap.set(scNorm, {
      sc_normalized: scNorm,
      odp_system: odp,
      package_name: pkg,
      kpro_error_code: errCode,
      kpro_suberror_code: subErrCode,
      engineer_memo_short: memo.short,
      engineer_memo_full: memo.full,
      ps_date_kpro: psDateKpro,
      status_kpro: upperStatus,
      status_date_kpro: statusDateKpro
    });

    insertMap.set(scNorm, {
      sc_normalized: scNorm,
      sc_raw_bima: rawSc,
      secondary_ref: null,
      customer_name: cleanStr(r['CUSTOMER_NAME']),
      service_no: cleanNumStr(r['SERVICENUM']),
      workzone: sto ? sto.toUpperCase() : null,
      product_name: String(r['DESC_TASK'] || '').toLowerCase().includes('delivery_orbit') ? 'ORBIT' : (inferProductName(r['PRODUCT'], scNorm) || 'INDIHOME'),
      crm_order_type: cleanStr(r['CRMORDERTYPE']) || 'CREATE',
      raw_status: upperStatus,
      status_mapped: mappedStatus,
      date_created: toIsoDate(r['DATECREATED']),
      booking_date: toIsoDate(r['TGL_MANJA']),
      status_date: null,
      odp_system: odp,
      package_name: pkg,
      kpro_error_code: errCode,
      kpro_suberror_code: subErrCode,
      engineer_memo_short: memo.short,
      engineer_memo_full: memo.full,
      ps_date_kpro: psDateKpro,
      status_kpro: upperStatus,
      status_date_kpro: statusDateKpro
    });

    const woNum = cleanStr(r['WONUM']);
    if (woNum) {
      woMap.set(woNum, {
        wo_number: woNum,
        sc_normalized: scNorm,
        description: cleanStr(r['DESC_TASK']) || '',
        wo_status: upperStatus || null // status asli KPRO (COMPWORK, STARTWORK, dll.), bukan hasil normalisasi
      });
    }
  });

  return {
    enrich: Array.from(enrichMap.values()),
    inserts: Array.from(insertMap.values()),
    workorders: Array.from(woMap.values()),
    skippedOutside: skippedOutside
  };
}

/**
 * XPRO Baru Parser (report_report_DDMMYYYY — 60 kolom)
 * - Booking Date HSI diambil EKSKLUSIF dari kolom TANGGAL_MANJA (disimpan ke booking_date_xpro)
 * - TIDAK memakai TGL_MANJA karena mengandung nilai 1970-01-01 pada sebagian baris kosong
 */
function parseXproRows(rows, opts = { onlyValidSA: true }) {
  const onlyValidSA = opts ? (opts.onlyValidSA !== false && opts.onlyBts !== false) : true;
  const enrichMap = new Map();
  const insertMap = new Map();
  const woMap = new Map();
  let skippedOutside = 0;

  rows.forEach(r => {
    const rawId = cleanNumStr(r['ORDER_ID']);
    if (!rawId) return;
    const sto = cleanStr(r['STO']);
    if (onlyValidSA && !isValidSaSto(sto)) {
      skippedOutside++;
      return;
    }

    const scNorm = rawId.toUpperCase().startsWith('SC') ? rawId.toUpperCase() : 'SC' + rawId;

    const rawStatusBima = cleanStr(r['STATUS_BIMA']);
    const upperStatusBima = rawStatusBima ? rawStatusBima.toUpperCase() : null;
    const kelompokStatus = cleanStr(r['KELOMPOK_STATUS']);
    const upperKelompok = kelompokStatus ? kelompokStatus.toUpperCase() : null;
    const mappedStatus = mapXproStatus(upperStatusBima, upperKelompok);

    const comment = cleanStr(r['ISI_COMMENT']);
    const xproMemo = cleanStr(r['ENGINEERMEMO_WOA']);
    const pkg = cleanStr(r['PACKAGE_NAME']);
    const groupPaket = cleanStr(r['GROUP_PAKET']);
    const effectivePkg = pkg || (groupPaket && groupPaket.toUpperCase() !== 'OTHER' ? groupPaket : null);
    const odp = cleanStr(r['LOC_ID']);
    const psDateXpro = parseXproPsDate(r['TGL_PS'], r['LAST_UPDATED_DATE']);
    const lastUpdatedXpro = toIsoDate(r['LAST_UPDATED_DATE']);
    const bookingDateXpro = toIsoDate(r['TANGGAL_MANJA']); // EKSKLUSIF TANGGAL_MANJA untuk HSI
    const subErr = cleanStr(r['SUBERRORCODE_WOA']);
    const typeTrans = cleanStr(r['TYPE_TRANS']);
    const upperType = typeTrans ? typeTrans.toUpperCase() : '';
    const crmType = XPRO_TYPE_TRANS_MAP[upperType] || typeTrans || 'New Install';

    enrichMap.set(scNorm, {
      sc_normalized: scNorm,
      odp_system: odp,
      package_name: effectivePkg,
      xpro_comment: comment ? comment.slice(0, 600) : null,
      status_xpro: upperStatusBima,
      xpro_kelompok_status: upperKelompok,
      ps_date_xpro: psDateXpro,
      last_updated_xpro: lastUpdatedXpro,
      booking_date_xpro: bookingDateXpro,
      xpro_suberror: subErr,
      xpro_memo: xproMemo ? xproMemo.slice(0, 600) : null
    });

    insertMap.set(scNorm, {
      sc_normalized: scNorm,
      sc_raw_bima: scNorm,
      secondary_ref: null,
      customer_name: cleanStr(r['CUSTOMER_NAME']),
      service_no: cleanNumStr(r['SPEEDY']) || cleanNumStr(r['POTS']),
      workzone: sto ? sto.toUpperCase() : null,
      product_name: 'HSI',
      crm_order_type: crmType,
      raw_status: upperStatusBima || upperKelompok,
      status_mapped: mappedStatus,
      date_created: toIsoDate(r['ORDER_DATE']),
      booking_date: bookingDateXpro,
      booking_date_xpro: bookingDateXpro,
      status_date: null,
      odp_system: odp,
      package_name: effectivePkg,
      xpro_comment: comment ? comment.slice(0, 600) : null,
      status_xpro: upperStatusBima,
      xpro_kelompok_status: upperKelompok,
      ps_date_xpro: psDateXpro,
      last_updated_xpro: lastUpdatedXpro,
      xpro_suberror: subErr,
      xpro_memo: xproMemo ? xproMemo.slice(0, 600) : null
    });

    const woNum = cleanStr(r['WONUM']);
    if (woNum) {
      woMap.set(woNum, {
        wo_number: woNum,
        sc_normalized: scNorm,
        description: cleanStr(typeTrans) || '',
        wo_status: upperStatusBima || null // status asli BIMA di XPRO (COMPWORK, STARTWORK, dll.), bukan hasil normalisasi
      });
    }
  });

  return {
    enrich: Array.from(enrichMap.values()),
    inserts: Array.from(insertMap.values()),
    workorders: Array.from(woMap.values()),
    skippedOutside: skippedOutside
  };
}
