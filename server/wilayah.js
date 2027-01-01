/**
 * Master 34 Provinsi Baku (persis urutan & ejaan template REKAPITULASI DATA PASPOR SUDAH TRIAL NUSUK)
 * plus kamus pemetaan Kabupaten/Kota -> Kode Provinsi (1..34).
 */

const PROVINCES = [
  { code: 1, label: 'ACEH', aliases: ['ACEH', 'NAD', 'NANGGROE ACEH DARUSSALAM'] },
  { code: 2, label: 'SUMATERA UTARA', aliases: ['SUMATERA UTARA', 'SUMUT'] },
  { code: 3, label: 'SUMATERA BARAT', aliases: ['SUMATERA BARAT', 'SUMBAR'] },
  { code: 4, label: 'R I A U', aliases: ['RIAU', 'R I A U'] },
  { code: 5, label: 'J A M B I', aliases: ['JAMBI', 'J A M B I'] },
  { code: 6, label: 'SUMATERA SELATAN', aliases: ['SUMATERA SELATAN', 'SUMSEL'] },
  { code: 7, label: 'BENGKULU', aliases: ['BENGKULU'] },
  { code: 8, label: 'LAMPUNG', aliases: ['LAMPUNG'] },
  { code: 9, label: 'DKI JAKARTA', aliases: ['DKI JAKARTA', 'JAKARTA', 'DKI'] },
  { code: 10, label: 'JAWA BARAT', aliases: ['JAWA BARAT', 'JABAR'] },
  { code: 11, label: 'JAWA TENGAH', aliases: ['JAWA TENGAH', 'JATENG'] },
  { code: 12, label: 'D.I. YOGYAKARTA', aliases: ['D.I. YOGYAKARTA', 'DI YOGYAKARTA', 'YOGYAKARTA', 'DIY', 'JOGJA'] },
  { code: 13, label: 'JAWA TIMUR', aliases: ['JAWA TIMUR', 'JATIM'] },
  { code: 14, label: 'B A L I', aliases: ['BALI', 'B A L I'] },
  { code: 15, label: 'NUSA TENGGARA BARAT', aliases: ['NUSA TENGGARA BARAT', 'NTB'] },
  { code: 16, label: 'NUSA TENGGARA TIMUR', aliases: ['NUSA TENGGARA TIMUR', 'NTT'] },
  { code: 17, label: 'KALIMANTAN BARAT', aliases: ['KALIMANTAN BARAT', 'KALBAR'] },
  { code: 18, label: 'KALIMANTAN TENGAH', aliases: ['KALIMANTAN TENGAH', 'KALTENG'] },
  { code: 19, label: 'KALIMANTAN SELATAN', aliases: ['KALIMANTAN SELATAN', 'KALSEL'] },
  { code: 20, label: 'KALIMANTAN TIMUR', aliases: ['KALIMANTAN TIMUR', 'KALTIM'] },
  { code: 21, label: 'SULAWESI UTARA', aliases: ['SULAWESI UTARA', 'SULUT'] },
  { code: 22, label: 'SULAWESI TENGAH', aliases: ['SULAWESI TENGAH', 'SULTENG'] },
  { code: 23, label: 'SULAWESI SELATAN', aliases: ['SULAWESI SELATAN', 'SULSEL'] },
  { code: 24, label: 'SULAWESI TENGGARA', aliases: ['SULAWESI TENGGARA', 'SULTRA'] },
  { code: 25, label: 'M A L U K U', aliases: ['MALUKU', 'M A L U K U'] },
  { code: 26, label: 'P A P U A', aliases: ['PAPUA', 'P A P U A'] },
  { code: 27, label: 'BANGKA BELITUNG', aliases: ['BANGKA BELITUNG', 'KEPULAUAN BANGKA BELITUNG', 'BABEL'] },
  { code: 28, label: 'B A N T E N', aliases: ['BANTEN', 'B A N T E N'] },
  { code: 29, label: 'GORONTALO', aliases: ['GORONTALO'] },
  { code: 30, label: 'MALUKU UTARA', aliases: ['MALUKU UTARA', 'MALUT'] },
  { code: 31, label: 'KEPULAUAN RIAU', aliases: ['KEPULAUAN RIAU', 'KEPRI'] },
  { code: 32, label: 'SULAWESI BARAT', aliases: ['SULAWESI BARAT', 'SULBAR'] },
  { code: 33, label: 'PAPUA BARAT', aliases: ['PAPUA BARAT', 'PAPBAR'] },
  { code: 34, label: 'KALIMANTAN UTARA', aliases: ['KALIMANTAN UTARA', 'KALTARA'] }
];

// Kamus keyword Kabupaten/Kota Indonesia -> kode provinsi (1..34)
const KABUPATEN_TO_PROVINCE = {
  // 1. ACEH
  'ACEH': 1, 'BANDA ACEH': 1, 'SABANG': 1, 'LHOKSEUMAWE': 1, 'LANGSA': 1, 'SUBULUSSALAM': 1,
  'PIDIE': 1, 'BIREUEN': 1, 'SIMEULUE': 1, 'BENER MERIAH': 1, 'GAYO LUES': 1, 'NAGAN RAYA': 1,
  // 2. SUMATERA UTARA
  'MEDAN': 2, 'BINJAI': 2, 'TEBING TINGGI': 2, 'PEMATANGSIANTAR': 2, 'PEMATANG SIANTAR': 2,
  'TANJUNGBALAI': 2, 'SIBOLGA': 2, 'PADANGSIDIMPUAN': 2, 'GUNUNGSITOLI': 2, 'DELI SERDANG': 2,
  'LANGKAT': 2, 'KARO': 2, 'SIMALUNGUN': 2, 'ASAHAN': 2, 'LABUHANBATU': 2, 'TAPANULI': 2,
  'NIAS': 2, 'MANDAILING NATAL': 2, 'TOBA': 2, 'DAIRI': 2, 'SERDANG BEDAGAI': 2, 'BATUBARA': 2,
  'BATU BARA': 2, 'PADANG LAWAS': 2, 'HUMBANG HASUNDUTAN': 2, 'PAKPAK BHARAT': 2, 'SAMOSIR': 2,
  // 3. SUMATERA BARAT
  'PADANG': 3, 'BUKITTINGGI': 3, 'PAYAKUMBUH': 3, 'SOLOK': 3, 'SAWAHLUNTO': 3, 'PARIAMAN': 3,
  'AGAM': 3, 'LIMA PULUH KOTA': 3, 'PASAMAN': 3, 'PESISIR SELATAN': 3, 'SIJUNJUNG': 3,
  'TANAH DATAR': 3, 'DHARMASRAYA': 3, 'MENTAWAI': 3,
  // 4. RIAU
  'PEKANBARU': 4, 'DUMAI': 4, 'KAMPAR': 4, 'BENGKALIS': 4, 'INDRAGIRI': 4, 'PELALAWAN': 4,
  'ROKAN': 4, 'SIAK': 4, 'KUANTAN SINGINGI': 4, 'MERANTI': 4,
  // 5. JAMBI
  'JAMBI': 5, 'SUNGAI PENUH': 5, 'BATANGHARI': 5, 'BUNGO': 5, 'KERINCI': 5, 'MERANGIN': 5,
  'MUARO JAMBI': 5, 'SAROLANGUN': 5, 'TANJUNG JABUNG': 5, 'TEBO': 5,
  // 6. SUMATERA SELATAN
  'PALEMBANG': 6, 'PRABUMULIH': 6, 'PAGAR ALAM': 6, 'LUBUKLINGGAU': 6, 'BANYUASIN': 6,
  'EMPAT LAWANG': 6, 'LAHAT': 6, 'MUARA ENIM': 6, 'MUSI': 6, 'OGAN': 6, 'PENUKAL ABAB': 6,
  // 7. BENGKULU
  'BENGKULU': 7, 'KAUR': 7, 'KEPAHIANG': 7, 'LEBONG': 7, 'MUKOMUKO': 7, 'REJANG LEBONG': 7, 'SELUMA': 7,
  // 8. LAMPUNG
  'BANDAR LAMPUNG': 8, 'METRO': 8, 'LAMPUNG': 8, 'MESUJI': 8, 'PESAWARAN': 8, 'PESISIR BARAT': 8,
  'PRINGSEWU': 8, 'TANGGAMUS': 8, 'TULANG BAWANG': 8, 'WAY KANAN': 8,
  // 9. DKI JAKARTA
  'JAKARTA': 9, 'KEPULAUAN SERIBU': 9, 'JAKPUS': 9, 'JAKSEL': 9, 'JAKTIM': 9, 'JAKBAR': 9, 'JAKUT': 9,
  'JAKARTA PUSAT': 9, 'JAKARTA SELATAN': 9, 'JAKARTA TIMUR': 9, 'JAKARTA BARAT': 9, 'JAKARTA UTARA': 9,
  // 10. JAWA BARAT
  'BANDUNG': 10, 'BEKASI': 10, 'BOGOR': 10, 'CIMAHI': 10, 'CIREBON': 10, 'DEPOK': 10,
  'SUKABUMI': 10, 'TASIKMALAYA': 10, 'BANJAR': 10, 'CIAMIS': 10, 'CIANJUR': 10, 'GARUT': 10,
  'INDRAMAYU': 10, 'KARAWANG': 10, 'KUNINGAN': 10, 'MAJALENGKA': 10, 'PANGANDARAN': 10,
  'PURWAKARTA': 10, 'SUBANG': 10, 'SUMEDANG': 10, 'JABAR': 10,
  // 11. JAWA TENGAH
  'SEMARANG': 11, 'SURAKARTA': 11, 'SOLO': 11, 'MAGELANG': 11, 'PEKALONGAN': 11, 'SALATIGA': 11,
  'TEGAL': 11, 'BANJARNEGARA': 11, 'BANYUMAS': 11, 'BATANG': 11, 'BLORA': 11, 'BOYOLALI': 11,
  'BREBES': 11, 'CILACAP': 11, 'DEMAK': 11, 'GROBOGAN': 11, 'JEPARA': 11, 'KARANGANYAR': 11,
  'KEBUMEN': 11, 'KENDAL': 11, 'KLATEN': 11, 'KUDUS': 11, 'PATI': 11, 'PEMALANG': 11,
  'PURBALINGGA': 11, 'PURWOREJO': 11, 'REMBANG': 11, 'SRAGEN': 11, 'SUKOHARJO': 11,
  'TEMANGGUNG': 11, 'WONOGIRI': 11, 'WONOSOBO': 11,
  // 12. D.I. YOGYAKARTA
  'YOGYAKARTA': 12, 'BANTUL': 12, 'GUNUNGKIDUL': 12, 'GUNUNG KIDUL': 12, 'KULON PROGO': 12, 'SLEMAN': 12,
  // 13. JAWA TIMUR
  'SURABAYA': 13, 'MALANG': 13, 'BATU': 13, 'BLITAR': 13, 'KEDIRI': 13, 'MADIUN': 13,
  'MOJOKERTO': 13, 'PASURUAN': 13, 'PROBOLINGGO': 13, 'BANGKALAN': 13, 'BANYUWANGI': 13,
  'BOJONEGORO': 13, 'BONDOWOSO': 13, 'GRESIK': 13, 'JEMBER': 13, 'JOMBANG': 13, 'LAMONGAN': 13,
  'LUMAJANG': 13, 'MAGETAN': 13, 'NGANJUK': 13, 'NGAWI': 13, 'PACITAN': 13, 'PAMEKASAN': 13,
  'PONOROGO': 13, 'SAMPANG': 13, 'SIDOARJO': 13, 'SITUBONDO': 13, 'SUMENEP': 13,
  'TRENGGALEK': 13, 'TUBAN': 13, 'TULUNGAGUNG': 13,
  // 14. BALI
  'DENPASAR': 14, 'BADUNG': 14, 'BANGLI': 14, 'BULELENG': 14, 'GIANYAR': 14, 'JEMBRANA': 14,
  'KARANGASEM': 14, 'KLUNGKUNG': 14, 'TABANAN': 14,
  // 15. NTB
  'MATARAM': 15, 'BIMA': 15, 'DOMPU': 15, 'LOMBOK': 15, 'SUMBAWA': 15,
  // 16. NTT
  'KUPANG': 16, 'ALOR': 16, 'BELU': 16, 'ENDE': 16, 'FLORES': 16, 'LEMBATA': 16, 'MALAKA': 16,
  'MANGGARAI': 16, 'NAGEKEO': 16, 'NGADA': 16, 'ROTE NDAO': 16, 'SABU RAIJUA': 16, 'SIKKA': 16,
  'SUMBA': 16, 'TIMOR TENGAH': 16,
  // 17. KALIMANTAN BARAT
  'PONTIANAK': 17, 'SINGKAWANG': 17, 'BENGKAYANG': 17, 'KAPUAS HULU': 17, 'KAYONG UTARA': 17,
  'KETAPANG': 17, 'KUBU RAYA': 17, 'LANDAK': 17, 'MELAWI': 17, 'MEMPAWAH': 17, 'SAMBAS': 17,
  'SANGGAU': 17, 'SEKADAU': 17, 'SINTANG': 17,
  // 18. KALIMANTAN TENGAH
  'PALANGKARAYA': 18, 'PALANGKA RAYA': 18, 'BARITO SELATAN': 18, 'BARITO TIMUR': 18, 'BARITO UTARA': 18,
  'GUNUNG MAS': 18, 'KAPUAS': 18, 'KATINGAN': 18, 'KOTAWARINGIN': 18, 'LAMANDAU': 18,
  'MURUNG RAYA': 18, 'PULANG PISAU': 18, 'SUKAMARA': 18, 'SERUYAN': 18,
  // 19. KALIMANTAN SELATAN
  'BANJARMASIN': 19, 'BANJARBARU': 19, 'BALANGAN': 19, 'BARITO KUALA': 19, 'HULU SUNGAI': 19,
  'KOTABARU': 19, 'TABALONG': 19, 'TANAH BUMBU': 19, 'TANAH LAUT': 19, 'TAPIN': 19,
  // 20. KALIMANTAN TIMUR
  'SAMARINDA': 20, 'BALIKPAPAN': 20, 'BONTANG': 20, 'BERAU': 20, 'KUTAI': 20, 'MAHAKAM ULU': 20,
  'PASER': 20, 'PENAJAM': 20,
  // 21. SULAWESI UTARA
  'MANADO': 21, 'BITUNG': 21, 'KOTAMOBAGU': 21, 'TOMOHON': 21, 'BOLAANG MONGONDOW': 21,
  'SANGIHE': 21, 'SIAU': 21, 'TALAUD': 21, 'MINAHASA': 21,
  // 22. SULAWESI TENGAH
  'PALU': 22, 'BANGGAI': 22, 'BUOL': 22, 'DONGGALA': 22, 'MOROWALI': 22, 'PARIGI MOUTONG': 22,
  'POSO': 22, 'SIGI': 22, 'TOJO UNA': 22, 'TOLITOLI': 22,
  // 23. SULAWESI SELATAN
  'MAKASSAR': 23, 'PALOPO': 23, 'PAREPARE': 23, 'BANTAENG': 23, 'BARRU': 23, 'BONE': 23,
  'BULUKUMBA': 23, 'ENREKANG': 23, 'GOWA': 23, 'JENEPONTO': 23, 'SELAYAR': 23, 'LUWU': 23,
  'MAROS': 23, 'PANGKAJENE': 23, 'PANGKEP': 23, 'PINRANG': 23, 'SIDENRENG': 23, 'SIDRAP': 23,
  'SINJAI': 23, 'SOPPENG': 23, 'TAKALAR': 23, 'TANA TORAJA': 23, 'TORAJA UTARA': 23, 'WAJO': 23,
  // 24. SULAWESI TENGGARA
  'KENDARI': 24, 'BAUBAU': 24, 'BOMBANA': 24, 'BUTON': 24, 'KOLAKA': 24, 'KONAWE': 24,
  'MUNA': 24, 'WAKATOBI': 24,
  // 25. MALUKU
  'AMBON': 25, 'TUAL': 25, 'BURU': 25, 'ARU': 25, 'TANIMBAR': 25, 'MALUKU': 25, 'SERAM': 25,
  // 26. PAPUA
  'JAYAPURA': 26, 'ASMAT': 26, 'BIAK': 26, 'BOVEN DIGOEL': 26, 'DEIYAI': 26, 'DOGIYAI': 26,
  'INTAN JAYA': 26, 'JAYAWIJAYA': 26, 'KEEROM': 26, 'YAPEN': 26, 'LANNY JAYA': 26, 'MAMBERAMO': 26,
  'MAPPI': 26, 'MERAUKE': 26, 'MIMIKA': 26, 'NABIRE': 26, 'NDUGA': 26, 'PANIAI': 26,
  'PEGUNUNGAN BINTANG': 26, 'PUNCAK': 26, 'SARMI': 26, 'SUPIORI': 26, 'TOLIKARA': 26,
  'WAROPEN': 26, 'YAHUKIMO': 26, 'YALIMO': 26,
  // 27. BANGKA BELITUNG
  'PANGKALPINANG': 27, 'PANGKAL PINANG': 27, 'BANGKA': 27, 'BELITUNG': 27,
  // 28. BANTEN
  'SERANG': 28, 'CILEGON': 28, 'TANGERANG': 28, 'TANGSEL': 28, 'LEBAK': 28, 'PANDEGLANG': 28, 'BANTEN': 28,
  // 29. GORONTALO
  'GORONTALO': 29, 'BOALEMO': 29, 'BONE BOLANGO': 29, 'PAHUWATO': 29, 'POHUWATO': 29,
  // 30. MALUKU UTARA
  'TERNATE': 30, 'TIDORE': 30, 'HALMAHERA': 30, 'SULA': 30, 'MOROTAI': 30, 'TALIABU': 30,
  // 31. KEPULAUAN RIAU
  'BATAM': 31, 'TANJUNGPINANG': 31, 'TANJUNG PINANG': 31, 'BINTAN': 31, 'KARIMUN': 31,
  'ANAMBAS': 31, 'LINGGA': 31, 'NATUNA': 31,
  // 32. SULAWESI BARAT
  'MAMUJU': 32, 'MAJENE': 32, 'MAMASA': 32, 'PASANGKAYU': 32, 'POLEWALI MANDAR': 32,
  // 33. PAPUA BARAT
  'MANOKWARI': 33, 'SORONG': 33, 'FAKFAK': 33, 'KAIMANA': 33, 'MAYBRAT': 33, 'RAJA AMPAT': 33,
  'TAMBRAUW': 33, 'TELUK BINTUNI': 33, 'TELUK WONDAMA': 33,
  // 34. KALIMANTAN UTARA
  'TARAKAN': 34, 'BULUNGAN': 34, 'MALINAU': 34, 'NUNUKAN': 34, 'TANA TIDUNG': 34
};

function normalizeText(str) {
  return String(str || '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function getProvinceByCode(code) {
  return PROVINCES.find((p) => p.code === Number(code)) || null;
}

function resolveProvinceFromName(provText) {
  const norm = normalizeText(provText);
  if (!norm) return null;
  const compact = norm.replace(/[\s.]/g, '');
  for (const p of PROVINCES) {
    for (const alias of p.aliases) {
      if (norm === alias || compact === alias.replace(/[\s.]/g, '')) {
        return p;
      }
    }
  }
  return null;
}

function resolveProvinceFromKabupaten(kabText, fallbackProvCode = null) {
  const norm = normalizeText(kabText);
  if (norm) {
    // Urutkan keyword terpanjang dulu agar 'KAB. BANJAR' vs 'KOTA BANJAR' atau 'TANGERANG SELATAN' akurat
    const cleaned = norm
      .replace(/^KAB(\.|UPATEN)?\s+/, '')
      .replace(/^KOTA\s+(ADM(\.|INISTRASI)?\s+)?/, '');

    // Khusus: KOTA BANJAR = Jabar (10), KAB. BANJAR = Kalsel (19)
    if (norm.includes('KAB') && cleaned === 'BANJAR') {
      return getProvinceByCode(19);
    }
    if (norm.includes('KOTA') && cleaned === 'BANJAR') {
      return getProvinceByCode(10);
    }

    const keys = Object.keys(KABUPATEN_TO_PROVINCE).sort((a, b) => b.length - a.length);
    for (const key of keys) {
      if (cleaned.includes(key)) {
        return getProvinceByCode(KABUPATEN_TO_PROVINCE[key]);
      }
    }
  }
  if (fallbackProvCode) {
    return getProvinceByCode(fallbackProvCode);
  }
  return null;
}

// Fallback terakhir: 2 digit awal Nomor Porsi SISKOHAT -> kode provinsi baku (hanya dipakai jika kolom Provinsi & Kabupaten kosong)
const PORSI_PREFIX_TO_PROVINCE = {
  '01': 1, '02': 2, '03': 3, '04': 4, '05': 5, '06': 6, '07': 7, '08': 8,
  '09': 9, '10': 10, '11': 11, '12': 12, '13': 13, '14': 14, '15': 15, '16': 16,
  '17': 17, '18': 18, '19': 19, '20': 20, '21': 21, '22': 22, '23': 23, '24': 24,
  '25': 25, '26': 26, '27': 27, '28': 28, '29': 29, '30': 30, '31': 31, '32': 32,
  '33': 33, '34': 34, '35': 29, '36': 30, '37': 31, '38': 32, '39': 33, '40': 34
};

function resolveProvinceFromPorsiPrefix(nomorPorsi) {
  const s = String(nomorPorsi || '').trim();
  if (!/^\d{10}$/.test(s)) return null;
  const code = PORSI_PREFIX_TO_PROVINCE[s.slice(0, 2)];
  return code ? getProvinceByCode(code) : null;
}

module.exports = {
  PROVINCES,
  normalizeText,
  getProvinceByCode,
  resolveProvinceFromName,
  resolveProvinceFromKabupaten,
  resolveProvinceFromPorsiPrefix
};
