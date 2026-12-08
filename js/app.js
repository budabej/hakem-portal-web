// -----------------------------------------------------------------------
// Hakem Portalı - istemci tarafı mantık.
// Bu dosya SADECE anon (public) Supabase anahtarını kullanır. Tüm veri
// koruması Supabase tarafında Row Level Security (RLS) ile sağlanır:
// bu kod bozuk/kötü niyetli olsa dahi bir hakem başka bir hakemin
// satırını okuyamaz (bkz. sql/schema.sql).
// -----------------------------------------------------------------------

const cfg = window.HAKEM_PORTAL_CONFIG;
const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

const el = (id) => document.getElementById(id);
const goster = (id, evet) => { el(id).hidden = !evet; };

let mevcutProfil = null;

async function baslat() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) {
    await girisSonrasi();
  } else {
    ekranGoster("giris");
  }
}

function ekranGoster(ad) {
  goster("girisEkrani", ad === "giris");
  goster("sifreEkrani", ad === "sifre");
  goster("panel", ad === "panel");
  goster("cikisBtn", ad === "panel" || ad === "sifre");
}

async function girisSonrasi() {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) { ekranGoster("giris"); return; }

  const { data: profil, error } = await sb
    .from("hakemler")
    .select("*")
    .eq("id", user.id)
    .single();

  if (error || !profil) {
    el("girisHata").textContent = "Profiliniz bulunamadı. Lütfen MHK ile iletişime geçin.";
    el("girisHata").hidden = false;
    await sb.auth.signOut();
    ekranGoster("giris");
    return;
  }

  mevcutProfil = profil;

  if (profil.sifre_degistirmesi_gerekiyor) {
    ekranGoster("sifre");
    return;
  }

  panelDoldur(profil);
  ekranGoster("panel");
  karneYukle(user.id);
  vizeAidatYukle(user.id);
  bekleyenTaleplerimiYukle(user.id);
  gorevGecmisiYukle(user.id);
}

function panelDoldur(profil) {
  el("hosgeldin").textContent = `Merhaba, ${profil.ad_soyad}`;
  el("pSicil").textContent = profil.sicil_no;
  el("pKademe").textContent = profil.kademe;
  el("pIl").textContent = profil.il || "—";
  el("pEgitim").textContent = profil.egitim || "—";
  el("pDil").textContent = profil.yabanci_dil || "—";
  el("iletisimEmail").value = profil.iletisim_email || "";
  el("telefon").value = profil.telefon || "";
  el("adres").value = profil.adres || "";
  terfiListesiCiz(profil);
}

function terfiListesiCiz(profil) {
  const asamalar = [
    { etiket: "Aday", tarih: profil.tarih_aday },
    { etiket: "İl", tarih: profil.tarih_il },
    { etiket: "Ulusal", tarih: profil.tarih_ulusal },
    { etiket: "Uluslararası", tarih: profil.tarih_uluslararasi },
  ].filter((a) => a.tarih);

  const ul = el("terfiListesi");
  if (asamalar.length === 0) {
    ul.innerHTML = `<li class="muted">Henüz terfi kaydı yok.</li>`;
    return;
  }
  asamalar.sort((a, b) => new Date(a.tarih) - new Date(b.tarih));
  ul.innerHTML = asamalar.map((a) =>
    `<li><strong>${kacir(a.etiket)}</strong> — ${kacir(a.tarih)}</li>`
  ).join("");
}

async function vizeAidatYukle(hakemId) {
  const [{ data: vize }, { data: aidat }] = await Promise.all([
    sb.from("hakem_vize_kayitlari").select("yil").eq("hakem_id", hakemId).order("yil", { ascending: false }),
    sb.from("hakem_aidat_kayitlari").select("yil").eq("hakem_id", hakemId).order("yil", { ascending: false }),
  ]);
  yilListesiCiz("vizeListesi", vize || []);
  yilListesiCiz("aidatListesi", aidat || []);
}

function yilListesiCiz(containerId, kayitlar) {
  const kapsayici = el(containerId);
  if (kayitlar.length === 0) {
    kapsayici.innerHTML = `<span class="muted">Kayıt yok.</span>`;
    return;
  }
  kapsayici.innerHTML = kayitlar.map((k) => `<span class="yil-chip">${k.yil}</span>`).join("");
}

async function gorevGecmisiYukle(hakemId) {
  const { data, error } = await sb
    .from("gorevlendirmeler")
    .select("yarismalar(ad, tarih, yer)")
    .eq("hakem_id", hakemId);

  goster("gorevGecmisiBos", false);
  goster("gorevGecmisiTablo", false);

  if (error || !data || data.length === 0) {
    goster("gorevGecmisiBos", true);
    return;
  }

  const satirlar = data
    .map((g) => g.yarismalar)
    .filter(Boolean)
    .sort((a, b) => new Date(b.tarih || 0) - new Date(a.tarih || 0));

  const tbody = el("gorevGecmisiTbody");
  tbody.innerHTML = satirlar.map((y) => `
    <tr>
      <td>${kacir(y.ad)}</td>
      <td>${kacir(y.tarih)}</td>
      <td>${kacir(y.yer)}</td>
    </tr>
  `).join("");
  goster("gorevGecmisiTablo", true);
}

async function karneYukle(hakemId) {
  goster("karneYukleniyor", true);
  goster("karneBos", false);
  goster("karneTablo", false);

  const { data, error } = await sb
    .from("hakem_puanlari")
    .select("*")
    .eq("hakem_id", hakemId)
    .order("yarisma_tarihi", { ascending: false });

  goster("karneYukleniyor", false);

  if (error || !data || data.length === 0) {
    goster("karneBos", true);
    istatistikleriDoldur([]);
    return;
  }

  const tbody = el("karneTbody");
  tbody.innerHTML = "";
  for (const satir of data) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${kacir(satir.yarisma_adi)}</td>
      <td>${kacir(satir.yarisma_tarihi)}</td>
      <td>${kacir(satir.yarisma_yeri)}</td>
      <td>${kacir(satir.kategori_adi)}</td>
      <td>${kacir(satir.round)}</td>
      <td>${satir.puan ?? "—"}</td>
    `;
    tbody.appendChild(tr);
  }
  goster("karneTablo", true);
  istatistikleriDoldur(data);
}

function istatistikleriDoldur(data) {
  if (!data || data.length === 0) {
    goster("istatistikBos", true);
    goster("istatistikAlan", false);
    return;
  }
  goster("istatistikBos", false);
  goster("istatistikAlan", true);

  const buYilNo = new Date().getFullYear();
  const sonEsikYil = buYilNo - 1; // son 2 yil (bu yil dahil)

  const tumZaman = kategoriOzet(data);
  const sonYillar = kategoriOzet(data.filter((s) => {
    if (!s.yarisma_tarihi) return false;
    const yil = parseInt(String(s.yarisma_tarihi).slice(0, 4), 10);
    return yil >= sonEsikYil;
  }));

  listeDoldur("istTumBasarili", tumZaman.enIyi);
  listeDoldur("istTumBasarisiz", tumZaman.enKotu);
  listeDoldur("istSonBasarili", sonYillar.enIyi);
  listeDoldur("istSonBasarisiz", sonYillar.enKotu);
}

function kategoriOzet(satirlar) {
  const grup = new Map();
  for (const s of satirlar) {
    if (s.puan === null || s.puan === undefined || !s.kategori_adi) continue;
    const g = grup.get(s.kategori_adi) || { toplam: 0, adet: 0 };
    g.toplam += Number(s.puan);
    g.adet += 1;
    grup.set(s.kategori_adi, g);
  }
  const liste = [...grup.entries()].map(([kategori, g]) => ({
    kategori, ortalama: g.toplam / g.adet, adet: g.adet,
  }));
  return {
    enIyi: [...liste].sort((a, b) => b.ortalama - a.ortalama).slice(0, 3),
    enKotu: [...liste].sort((a, b) => a.ortalama - b.ortalama).slice(0, 3),
  };
}

function listeDoldur(id, kayitlar) {
  const ul = el(id);
  if (!kayitlar || kayitlar.length === 0) {
    ul.innerHTML = `<li class="muted">Yeterli veri yok.</li>`;
    return;
  }
  ul.innerHTML = kayitlar.map((k) =>
    `<li>${kacir(k.kategori)} — <strong>${k.ortalama.toFixed(1)}</strong> (${k.adet} kayıt)</li>`
  ).join("");
}

function kacir(deger) {
  if (deger === null || deger === undefined) return "—";
  const d = document.createElement("div");
  d.textContent = deger;
  return d.innerHTML;
}

// ---- Olay dinleyicileri ----

el("girisForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  el("girisHata").hidden = true;
  const email = el("girisEmail").value.trim();
  const sifre = el("girisSifre").value;

  const { error } = await sb.auth.signInWithPassword({ email, password: sifre });
  if (error) {
    el("girisHata").textContent = "Giriş başarısız: e-posta ya da şifre hatalı.";
    el("girisHata").hidden = false;
    return;
  }
  await girisSonrasi();
});

el("sifreForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  el("sifreHata").hidden = true;
  const s1 = el("yeniSifre1").value;
  const s2 = el("yeniSifre2").value;

  if (s1 !== s2) {
    el("sifreHata").textContent = "Girdiğiniz şifreler birbiriyle uyuşmuyor.";
    el("sifreHata").hidden = false;
    return;
  }

  const { error: sifreHata } = await sb.auth.updateUser({ password: s1 });
  if (sifreHata) {
    el("sifreHata").textContent = "Şifre kaydedilemedi: " + sifreHata.message;
    el("sifreHata").hidden = false;
    return;
  }

  const { data: { user } } = await sb.auth.getUser();
  await sb.from("hakemler").update({ sifre_degistirmesi_gerekiyor: false }).eq("id", user.id);

  await girisSonrasi();
});

const ALAN_ETIKETLERI_HAKEM = { telefon: "Telefon", iletisim_email: "E-posta", adres: "Adres" };

async function bekleyenTaleplerimiYukle(hakemId) {
  const { data: talepler } = await sb
    .from("degisiklik_talepleri")
    .select("alan, yeni_deger")
    .eq("hakem_id", hakemId)
    .eq("durum", "bekliyor");

  const kapsayici = el("iletisimBekleyen");
  if (!talepler || talepler.length === 0) {
    kapsayici.hidden = true;
    kapsayici.textContent = "";
    return;
  }
  kapsayici.textContent = "MHK onayı bekleyen değişiklikler: " + talepler
    .map((t) => `${ALAN_ETIKETLERI_HAKEM[t.alan] || t.alan} → "${t.yeni_deger}"`)
    .join(" · ");
  kapsayici.hidden = false;
}

el("iletisimForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const durum = el("iletisimDurum");
  durum.textContent = "Gönderiliyor…";

  const { data: { user } } = await sb.auth.getUser();

  const yeniler = {
    iletisim_email: el("iletisimEmail").value.trim(),
    telefon: el("telefon").value.trim(),
    adres: el("adres").value.trim(),
  };

  const degisenAlanlar = Object.keys(yeniler).filter(
    (alan) => yeniler[alan] !== (mevcutProfil[alan] || "")
  );

  if (degisenAlanlar.length === 0) {
    durum.textContent = "Değişiklik yok.";
    setTimeout(() => { durum.textContent = ""; }, 2500);
    return;
  }

  const kayitlar = degisenAlanlar.map((alan) => ({
    hakem_id: user.id,
    alan,
    eski_deger: mevcutProfil[alan] || null,
    yeni_deger: yeniler[alan],
    talep_eden: user.id,
  }));

  const { error } = await sb.from("degisiklik_talepleri").insert(kayitlar);

  durum.textContent = error
    ? "Gönderilemedi: " + error.message
    : "Değişiklik isteğiniz MHK onayına gönderildi (3 MHK üyesi onaylayınca profilinize yansır).";
  if (!error) await bekleyenTaleplerimiYukle(user.id);
  setTimeout(() => { durum.textContent = ""; }, 5000);
});

el("cikisBtn").addEventListener("click", async () => {
  await sb.auth.signOut();
  mevcutProfil = null;
  el("girisForm").reset();
  ekranGoster("giris");
});

el("sifremiUnuttumLink").addEventListener("click", (e) => {
  e.preventDefault();
  const kutu = el("sifreTalepKutusu");
  kutu.hidden = !kutu.hidden;
});

el("sifreTalepForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const durum = el("sifreTalepDurum");
  durum.textContent = "Gönderiliyor…";

  const kayit = {
    ad_soyad: el("stAdSoyad").value.trim(),
    sicil_no: el("stSicil").value ? parseInt(el("stSicil").value, 10) : null,
    giris_email: el("stEmail").value.trim() || null,
    telefon: el("stTelefon").value.trim() || null,
    not_: el("stNot").value.trim() || null,
  };

  const { error } = await sb.from("sifre_talepleri").insert(kayit);
  durum.textContent = error
    ? "Gönderilemedi: " + error.message
    : "Talebiniz alındı. MHK sizinle iletişime geçerek yeni şifrenizi iletecektir.";
  if (!error) el("sifreTalepForm").reset();
});

baslat();
