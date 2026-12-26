/* PATOX LIVE — Roleta e loja da Área do Streamer
   O sorteio acontece no servidor (função roleta_girar). Esta página só mostra o resultado. */
(async function () {
  const { sb, esc, toast, exigirLogin, montarMenu, numero, moeda } = window.PATOX;
  const auth = await exigirLogin();
  if (!auth) return;
  const { perfil, sessao } = auth;
  montarMenu(perfil);

  const $ = (id) => document.getElementById(id);
  const app = $("app");
  const admin = perfil.papel === "admin";
  const verComo = admin ? new URLSearchParams(location.search).get("ver") : null;
  const PATO = "../assets/images/roleta/pato-roleta-520.webp";
  const QUACK = "../assets/audio/quack.mp3";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DUR = reduce ? 400 : 4200;
  const C = 200, R = 184;

  let E = null, FATIAS = [], ITENS = [], HIST = [], MURAL = [];
  let busy = false, rot = 0, natal = false, anoNovo = false, festa = false;
  let som = true;
  try { som = localStorage.getItem("patox-roleta-som") !== "0"; } catch (_) {}

  const ERROS = {
    sem_tickets: "Você está sem tickets. Faça live para ganhar mais: eles chegam no dia seguinte, quando o Backstage atualiza.",
    ainda_nao_comecou: "A roleta ainda não abriu. Volte no dia do lançamento.",
    roleta_bloqueada: "A roleta ainda está fechada. A equipe da PATOX avisa quando abrir.",
    roleta_fechada: "A roleta não está aberta neste mês.",
    sem_criador: "Sua conta ainda não está ligada ao seu perfil do TikTok. Fale com a equipe da PATOX.",
    sem_acesso: "Sua conta não tem acesso. Fale com a equipe da PATOX.",
    sem_moedas: "Você não tem moedas suficientes para esse item.",
    sem_meta: "Pix e equipamentos são só para quem bateu a meta do Backstage no mês.",
    limite_streamer: "Você já chegou no limite do mês em Pix e equipamentos.",
    esgotado: "Esse item esgotou neste mês. O estoque volta no dia 1.",
    item_invalido: "Esse item não está mais na loja.",
  };
  function erroTexto(e) {
    const m = String((e && (e.message || e.details)) || e || "");
    for (const k in ERROS) if (m.includes(k)) return ERROS[k];
    return "Algo deu errado. Tente de novo em instantes.";
  }

  // ---------- formatos ----------
  const dataBR = (iso) => { const [, m, d] = String(iso).slice(0, 10).split("-"); return `${d}/${m}`; };
  const diaSemana = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("pt-BR", { weekday: "long", timeZone: "UTC" }).replace("-feira", ""); };
  const horas = (x) => { x = Math.max(0, Number(x) || 0); let h = Math.floor(x), m = Math.round((x - h) * 60); if (m === 60) { h++; m = 0; } return h ? `${h}h${m ? String(m).padStart(2, "0") : ""}` : `${m} min`; };
  const pct = (p) => (p * 100).toLocaleString("pt-BR", { minimumFractionDigits: p < 0.01 ? 2 : 1, maximumFractionDigits: p < 0.01 ? 2 : 1 }) + "%";
  const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;
  const quando = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Bahia" }).replace(",", " às");
  const proxMes = () => { const [y, m] = E.mes.split("-").map(Number); return new Date(Date.UTC(y, m, 15)).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" }); };

  // ---------- carregar ----------
  async function carregarEstado() {
    const { data, error } = await sb.rpc("roleta_estado", verComo ? { p_criador: verComo } : {});
    if (error) throw error;
    E = data;
  }
  async function carregarHist() {
    let q = sb.from("roleta_giros").select("fatia_id, moedas, raro, convertido, criado_em").eq("mes", E.mes);
    q = verComo ? q.eq("criador_id", verComo).eq("teste", false) : q.eq("user_id", sessao.user.id).eq("teste", !!E.teste);
    const { data } = await q.order("id", { ascending: false }).limit(10);
    HIST = data || [];
  }
  async function carregarMural() {
    const { data } = await sb.rpc("roleta_mural");
    MURAL = Array.isArray(data) ? data : [];
  }
  async function atualizar() {
    try {
      await carregarEstado();
      await Promise.all([carregarHist(), carregarMural()]);
    } catch (_) {}
    render();
  }

  function telaSimples(titulo, texto) {
    app.innerHTML = `<div class="rl-espera"><img src="${PATO}" width="520" height="565" alt=""><h1>${esc(titulo)}</h1><p>${esc(texto)}</p><a class="btn btn--primary" href="curso.html">Ir para as aulas</a></div>`;
  }

  try {
    await carregarEstado();
  } catch (e) {
    telaSimples("Não deu para abrir a roleta", erroTexto(e));
    return;
  }
  if (!E || !E.existe) { telaSimples("A roleta deste mês ainda não abriu", "Assim que a equipe da PATOX abrir, ela aparece aqui."); return; }
  if (E.bloqueada && !E.admin) { telaSimples(E.tema === "natal" ? "A Roleta de Natal está chegando" : E.tema === "ano_novo" ? "A Roleta de Ano Novo está chegando" : "A roleta está chegando", "A equipe da PATOX vai avisar quando ela abrir. Enquanto isso, bora fazer live!"); return; }
  if (E.sem_criador) { telaSimples("Falta ligar a sua conta", "Sua conta ainda não está ligada ao seu perfil do TikTok. Chame a equipe da PATOX que a gente resolve rapidinho."); return; }

  const [rf, ri] = await Promise.all([
    sb.from("roleta_fatias").select("id, nome, tipo, moedas, chance, preco, graus, cor, ordem").eq("ativo", true).order("ordem"),
    sb.from("loja_itens").select("id, nome, tipo, moedas, estoque_mes, obs, ordem").eq("ativo", true).order("ordem"),
    carregarHist(), carregarMural(),
  ]);
  FATIAS = rf.data || [];
  ITENS = ri.data || [];
  if (!FATIAS.length) { telaSimples("A roleta está em manutenção", "Volte daqui a pouco."); return; }
  let acc = 0;
  const grausDia = (E.bonus_hoje && E.bonus_hoje.graus) || E.graus_mes;
  for (const s of FATIAS) { const g = Number(grausDia && grausDia[s.id] != null ? grausDia[s.id] : s.graus); s.a0 = acc; acc += g; s.a1 = acc; s.deg = g; s.raro = s.tipo === "raro"; }
  const escala = 360 / acc;
  if (Math.abs(acc - 360) > 0.01) for (const s of FATIAS) { s.a0 *= escala; s.a1 *= escala; s.deg *= escala; }

  natal = E.tema === "natal";
  anoNovo = E.tema === "ano_novo";
  festa = natal || anoNovo;
  const ANO = anoNovo ? new Date(E.mes + "T12:00:00").getFullYear() + 1 : null; // tema de Ano Novo de dezembro/2026 → 2027
  document.body.classList.toggle("rl-natal", natal);
  document.body.classList.toggle("rl-anonovo", anoNovo);
  document.body.classList.toggle("rl-sorte", !!E.bonus_hoje);
  const rl = $("rl");
  app.replaceChildren(rl);
  rl.hidden = false;

  // ---------- roleta ----------
  const pt = (a, r) => [C + r * Math.sin(a * Math.PI / 180), C - r * Math.cos(a * Math.PI / 180)];
  const tinta = (cor) => { const c = cor.replace("#", ""); const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? "#1D0C30" : "#F6EFD3"; };
  const rotulo = (s) => s.raro ? s.nome.replace(/ sem fio| 18"/g, "") : s.nome;
  // chance num dia normal do mês (a regra do mês pode mudar a chance padrão da fatia)
  const chanceNormal = (s) => Number(E.chances_mes && E.chances_mes[s.id] != null ? E.chances_mes[s.id] : s.chance);
  const trancada = (s) => s.raro && !E.bonus_hoje && chanceNormal(s) === 0;
  function montarRoleta() {
    const fatias = FATIAS.map((s) => {
      const [x0, y0] = pt(s.a0, R), [x1, y1] = pt(s.a1, R), m = (s.a0 + s.a1) / 2, ink = tinta(s.cor);
      const txt = esc(rotulo(s));
      return `<g${trancada(s) ? ' opacity=".42"' : ""}><path d="M${C} ${C}L${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 ${s.deg > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z" style="fill:${s.cor};stroke:#1D0C30;stroke-width:1.5"/>` +
        (m < 180
          ? `<text class="rl-wl${s.raro ? " raro" : ""}" transform="translate(${C} ${C}) rotate(${(m - 90).toFixed(2)})" x="${R - 14}" y="0" text-anchor="end" dominant-baseline="central" style="fill:${ink}">${txt}</text>`
          : `<text class="rl-wl${s.raro ? " raro" : ""}" transform="translate(${C} ${C}) rotate(${(m + 90).toFixed(2)})" x="${-(R - 14)}" y="0" text-anchor="start" dominant-baseline="central" style="fill:${ink}">${txt}</text>`) + "</g>";
    }).join("");
    const cores = natal ? ["#D7263D", "#2BB061", "#FBD46A"] : anoNovo ? ["#FBD46A", "#FFFFFF", "#E91E56"] : ["#E0A21B", "#F6EFD3"];
    let bulbs = "";
    for (let i = 0; i < 28; i++) { const [x, y] = pt(i * 360 / 28, R + 7); bulbs += `<circle class="rl-bulb${i % 2 ? " b" : ""}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" style="fill:${cores[i % cores.length]}"/>`; }
    const azevinho = natal ? `<g transform="translate(${C} ${C - 44})"><path d="M0 0C-6-10-20-12-30-6C-24-5-22 0-26 4C-16 6-6 4 0 0Z" fill="#1F8A4C" stroke="#0F5A2E" stroke-width="1.2"/><path d="M0 0C6-10 20-12 30-6C24-5 22 0 26 4C16 6 6 4 0 0Z" fill="#2BB061" stroke="#0F5A2E" stroke-width="1.2"/><circle cx="-4" cy="-3" r="4.5" fill="#D7263D"/><circle cx="4" cy="-3" r="4.5" fill="#E53950"/><circle cx="0" cy="-8" r="4.5" fill="#D7263D"/></g>`
      : anoNovo ? `<g transform="translate(${C} ${C - 50})"><rect x="-27" y="-10" width="54" height="20" rx="10" style="fill:#E0A21B;stroke:#FBD46A;stroke-width:1.5"/><text x="0" y="4.5" text-anchor="middle" style="fill:#1D0C30;font:800 12px Unbounded,sans-serif">${ANO}</text></g>` : "";
    $("rl-wheel").innerHTML = `<circle cx="${C}" cy="${C}" r="${R + 12}" style="fill:#1D0C30"/>${bulbs}` +
      `<g id="rl-rot">${fatias}</g>` +
      `<circle cx="${C}" cy="${C}" r="46" style="fill:#1D0C30;stroke:${natal ? "#D7263D" : anoNovo ? "#E0A21B" : "#B08CE8"};stroke-width:4"/>` +
      `<ellipse cx="${C}" cy="${C - 4}" rx="17" ry="22" style="fill:#F6EFD3"/>` +
      `<text x="${C}" y="${C + 33}" text-anchor="middle" style="fill:#F6F1FC;font:700 10px Unbounded,sans-serif">PATOX</text>${azevinho}` +
      `<path d="M186 0 L214 0 L200 34 Z" style="fill:#E91E56;stroke:#fff;stroke-width:2;stroke-linejoin:round"/>`;
    const g = $("rl-rot");
    g.style.transition = "none";
    g.style.transform = `rotate(${rot}deg)`;
    g.getBoundingClientRect();
    g.style.transition = `transform ${DUR}ms cubic-bezier(.15,.75,.15,1)`;
  }

  // ---------- cenário (pato, dinheiro e Natal) ----------
  function cenario() {
    let sd = 11; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647;
    const nota = (x, y, r, k) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${k})"><rect x="-40" y="-20" width="80" height="40" rx="4" fill="#DDEFD6" stroke="#5E8F56" stroke-width="2"/><rect x="-34" y="-14" width="68" height="28" rx="2" fill="none" stroke="#8DBA85" stroke-width="1.2" stroke-dasharray="3 3"/><circle r="9" fill="#BFE0B6" stroke="#5E8F56"/><text y="3.5" text-anchor="middle" style="font:800 9px Unbounded,sans-serif;fill:#2F5A29">R$</text></g>`;
    let fundo = "";
    [[520, 60, 18, 1], [560, 200, -14, .9], [400, 40, -8, .8], [40, 470, -22, .9], [300, 485, 10, .8], [30, 40, 16, .7]].forEach((b) => (fundo += nota(...b)));
    for (let i = 0; i < 16; i++) { const r = 6 + rnd() * 8; fundo += `<ellipse cx="${(rnd() * 600).toFixed(0)}" cy="${(rnd() * 500).toFixed(0)}" rx="${r.toFixed(1)}" ry="${(r * .42).toFixed(1)}" fill="#E0A21B" stroke="#FBD46A" stroke-width="1.5"/>`; }
    for (let i = 0; i < 10; i++) { const x = rnd() * 600, y = rnd() * 500, k = 3 + rnd() * 5; fundo += `<path d="M${x} ${y - k}L${x + k * .3} ${y - k * .3}L${x + k} ${y}L${x + k * .3} ${y + k * .3}L${x} ${y + k}L${x - k * .3} ${y + k * .3}L${x - k} ${y}L${x - k * .3} ${y - k * .3}Z" fill="#FBD46A" opacity=".8"/>`; }
    if (natal) {
      const floco = (x, y, k, o) => `<g transform="translate(${x} ${y}) scale(${k})" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity="${o}">${[0, 60, 120].map((a) => `<path transform="rotate(${a})" d="M0-10V10M-3-7 0-10 3-7M-3 7 0 10 3 7"/>`).join("")}</g>`;
      [[80, 90, 1.1, .5], [560, 130, .9, .45], [470, 30, .7, .4], [250, 470, .8, .35], [585, 330, .7, .4], [150, 25, .6, .35]].forEach((f) => (fundo += floco(...f)));
    }
    if (anoNovo) {
      const fogo = (x, y, k, cor, o) => `<g transform="translate(${x} ${y}) scale(${k})" stroke="${cor}" stroke-width="2" stroke-linecap="round" opacity="${o}">${Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${i * 30})" d="M0-7V-17"/>`).join("")}<circle r="2.4" fill="${cor}" stroke="none"/></g>`;
      [[85, 85, 1.5, "#FBD46A", .6], [550, 120, 1.2, "#E91E56", .55], [470, 30, .9, "#FFFFFF", .45], [245, 465, 1, "#B08CE8", .45], [580, 330, .9, "#FBD46A", .5], [150, 28, .8, "#E91E56", .4]].forEach((f) => (fundo += fogo(...f)));
    }
    $("rl-stagebg").innerHTML = fundo;

    let raios = ""; for (let i = 0; i < 16; i++) { const a0 = i / 16 * 6.283, a1 = a0 + .17; raios += `<path d="M200 200L${(200 + 1100 * Math.cos(a0)).toFixed(0)} ${(200 + 1100 * Math.sin(a0)).toFixed(0)}L${(200 + 1100 * Math.cos(a1)).toFixed(0)} ${(200 + 1100 * Math.sin(a1)).toFixed(0)}Z" fill="#FBD46A" opacity=".08"/>`; }
    const cn = (x, y) => `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="11" ry="4.6" fill="#FBD46A" stroke="#B07D0C" stroke-width="1.3"/>`;
    let atras = "", frente = "";
    for (let i = 0; i < 46; i++) { const t = .05 + rnd() * .9, x = 400 * t, top = 420 - 360 * t * (1 - t), y = Math.min(top + 5 + rnd() * (416 - top), 414); atras += cn(x, y); }
    for (let i = 0; i < 16; i++) frente += cn(95 + rnd() * 210, 384 + rnd() * 28);
    let gorro = "", presentes = "";
    if (natal) {
      gorro = `<g><path d="M163 40C160 12 180-10 212-12C238-13 258 0 268 22L259 28C249 14 238 12 230 18C233 24 234 31 235 40Z" fill="#D7263D" stroke="#8E1022" stroke-width="2" stroke-linejoin="round"/><path d="M178 20C190 4 206-2 222-2" stroke="#F05468" stroke-width="5" stroke-linecap="round" fill="none" opacity=".7"/><rect x="153" y="30" width="90" height="19" rx="9.5" fill="#F7F4F9" stroke="#CFC6DA" stroke-width="1.5"/><circle cx="265" cy="30" r="11" fill="#F7F4F9" stroke="#CFC6DA" stroke-width="1.5"/></g>`;
      const caixa = (x, y, w, h, cor, fita) => `<g transform="translate(${x} ${y})"><rect x="0" y="0" width="${w}" height="${h}" rx="3" fill="${cor}" stroke="rgba(0,0,0,.25)" stroke-width="1.2"/><rect x="-3" y="-8" width="${w + 6}" height="10" rx="2.5" fill="${cor}" stroke="rgba(0,0,0,.25)" stroke-width="1.2"/><rect x="${w / 2 - 4}" y="-8" width="8" height="${h + 8}" fill="${fita}"/><path d="M${w / 2} -8C${w / 2 - 16} -24 ${w / 2 - 22} -6 ${w / 2} -8C${w / 2 + 22} -6 ${w / 2 + 16} -24 ${w / 2} -8Z" fill="${fita}" stroke="rgba(0,0,0,.2)"/></g>`;
      presentes = caixa(12, 338, 56, 46, "#D7263D", "#FBD46A") + caixa(334, 350, 46, 38, "#1F8A4C", "#F7F4F9") + caixa(64, 362, 34, 26, "#5E22A6", "#FBD46A");
    }
    if (anoNovo) {
      gorro = `<g transform="rotate(14 214 40)"><path d="M178 44L214-20L250 44Z" fill="#5E22A6" stroke="#2B1446" stroke-width="2" stroke-linejoin="round"/><path d="M190 22L238 22L232 11L196 11Z M182 36L246 36L241 27L187 27Z" fill="#FBD46A" opacity=".95"/><circle cx="200" cy="2" r="3" fill="#E91E56"/><circle cx="224" cy="-2" r="2.6" fill="#FFFFFF"/><ellipse cx="214" cy="45" rx="40" ry="7" fill="#E0A21B" stroke="#B07D0C" stroke-width="1.5"/><circle cx="214" cy="-22" r="8" fill="#FBD46A" stroke="#B07D0C" stroke-width="1.5"/></g>`;
      let sd3 = 5; const rnd3 = () => (sd3 = sd3 * 16807 % 2147483647) / 2147483647; const cc = ["#E91E56", "#FBD46A", "#FFFFFF", "#B08CE8", "#5E22A6"];
      for (let i = 0; i < 22; i++) { const x = 10 + rnd3() * 380, y = 300 + rnd3() * 110; presentes += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="7" height="3.5" rx="1" fill="${cc[i % cc.length]}" transform="rotate(${(rnd3() * 180).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`; }
    }
    $("rl-rich").innerHTML = `<svg viewBox="0 0 400 420"><defs><radialGradient id="rl-rg" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FBD46A" stop-opacity=".7"/><stop offset=".45" stop-color="#E0A21B" stop-opacity=".35"/><stop offset="1" stop-color="#FBD46A" stop-opacity="0"/></radialGradient><linearGradient id="rl-monte" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5C451"/><stop offset="1" stop-color="#B07D0C"/></linearGradient></defs>${raios}<circle cx="200" cy="200" r="250" fill="url(#rl-rg)"/><path d="M0 420Q200 240 400 420Z" fill="url(#rl-monte)"/>${atras}<image href="${PATO}" x="30" y="14" width="340" height="370"/>${gorro}${frente}${presentes}</svg>`;

    // monte de moedas do mergulho (prêmio raro)
    let sd2 = 7; const rnd2 = () => (sd2 = sd2 * 16807 % 2147483647) / 2147483647; let cs = "";
    for (let i = 0; i < 30; i++) { const t = .1 + rnd2() * .8, x = 8 + 204 * t, top = 100 - 180 * t * (1 - t), y = top + 6 + rnd2() * Math.max(2, 90 - top); cs += `<ellipse cx="${x.toFixed(1)}" cy="${Math.min(y, 97).toFixed(1)}" rx="9" ry="4" fill="#FBD46A" stroke="#B07D0C" stroke-width="1.2"/>`; }
    $("rl-dive").innerHTML = `<svg class="rl-dpile" viewBox="0 0 220 110" aria-hidden="true"><ellipse cx="110" cy="101" rx="106" ry="9" fill="#8A5F06"/><path d="M6 100Q110 8 214 100Z" fill="#E0A21B"/>${cs}</svg><div class="rl-diver"><img src="${PATO}" width="520" height="565" alt=""></div>`;

    // faixa abaixo do topo: brilhos dourados no Ano Novo
    if (anoNovo) {
      const brilho = (x, cor) => `<path transform="translate(${x} 13)" d="M0-8L2-2L8 0L2 2L0 8L-2 2L-8 0L-2-2Z" fill="${cor}"/>`;
      const pat = (id, x, cor) => `<pattern id="${id}" width="72" height="26" patternUnits="userSpaceOnUse">${brilho(x, cor)}</pattern>`;
      $("rl-rail").innerHTML = `<svg aria-hidden="true"><defs>${pat("rl-la", 12, "#FBD46A")}${pat("rl-lb", 36, "#FFFFFF")}${pat("rl-lc", 60, "#E91E56")}</defs><rect class="rl-tw" width="100%" height="100%" fill="url(#rl-la)"/><rect class="rl-tw b" width="100%" height="100%" fill="url(#rl-lb)"/><rect class="rl-tw c" width="100%" height="100%" fill="url(#rl-lc)"/></svg>`;
    }
    // faixa abaixo do topo: luzinhas no Natal
    if (natal) {
      const lamp = (x, cor) => `<g transform="translate(${x} 0)"><rect x="-2.5" y="9" width="5" height="4" rx="1" fill="#3B4A3B"/><path d="M0 12.5C-4.5 15-5 21 0 24C5 21 4.5 15 0 12.5Z" fill="${cor}"/></g>`;
      const pat = (id, x, cor) => `<pattern id="${id}" width="72" height="26" patternUnits="userSpaceOnUse">${lamp(x, cor)}</pattern>`;
      $("rl-rail").innerHTML = `<svg aria-hidden="true"><defs><pattern id="rl-fio" width="24" height="26" patternUnits="userSpaceOnUse"><path d="M0 4Q12 14 24 4" fill="none" stroke="#3B4A3B" stroke-width="1.6"/></pattern>${pat("rl-la", 12, "#E5384F")}${pat("rl-lb", 36, "#2BB061")}${pat("rl-lc", 60, "#FBD46A")}</defs><rect width="100%" height="100%" fill="url(#rl-fio)"/><rect class="rl-tw" width="100%" height="100%" fill="url(#rl-la)"/><rect class="rl-tw b" width="100%" height="100%" fill="url(#rl-lb)"/><rect class="rl-tw c" width="100%" height="100%" fill="url(#rl-lc)"/></svg>`;
    }
  }

  function neve() {
    if (!festa || reduce) return;
    const cv = $("rl-snow"), st = $("rl-stage"), ctx = cv.getContext("2d");
    let W = 0, H = 0, raf = 0, visivel = true;
    const flocos = [];
    function medir() {
      const r = st.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    medir();
    const CC = ["#FBD46A", "#FFFFFF", "#E91E56", "#B08CE8"];
    for (let i = 0; i < 55; i++) flocos.push({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 2.4, vy: .25 + Math.random() * .7, f: Math.random() * 6.28, c: CC[i % CC.length] });
    const passo = (t) => {
      ctx.clearRect(0, 0, W, H); ctx.fillStyle = "#fff";
      for (const p of flocos) {
        p.y += p.vy; p.x += Math.sin(t / 1100 + p.f) * .35;
        if (p.y > H + 4) { p.y = -4; p.x = Math.random() * W; }
        if (anoNovo) { // confete caindo
          ctx.globalAlpha = .55 + p.r / 8; ctx.fillStyle = p.c; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(t / 500 + p.f); ctx.fillRect(-p.r * 1.4, -p.r * .6, p.r * 2.8, p.r * 1.2); ctx.restore();
        } else { ctx.globalAlpha = .35 + p.r / 5; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill(); }
      }
      raf = requestAnimationFrame(passo);
    };
    const ligar = () => { cancelAnimationFrame(raf); if (visivel && !document.hidden) raf = requestAnimationFrame(passo); };
    if ("ResizeObserver" in window) new ResizeObserver(medir).observe(st);
    if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { visivel = e.isIntersecting; ligar(); }).observe(st);
    document.addEventListener("visibilitychange", ligar);
    ligar();
  }

  // ---------- regras de exibição ----------
  const modoTeste = () => !!E.teste;
  const aberta = () => modoTeste() || E.liberada;
  const podeGirar = () => !verComo && !busy && aberta() && E.tickets > 0;
  const missao = (id) => (E.missoes || []).find((m) => m.id === id);
  const metaBase = () => (E.missoes || []).filter((m) => m.regra === "meta_backstage").sort((a, b) => a.alvo - b.alvo)[0];
  const rarosRestantes = () => E.limite_raros_total == null ? null : Math.max(0, E.limite_raros_total - (E.raros_saidos || []).length);

  function setResult(txt, tipo) {
    const r = $("rl-result");
    r.className = "rl-result" + (tipo ? " " + tipo : "");
    r.textContent = txt;
  }
  const porHora = () => {
    const h = Number(E.horas_por_ticket || 2);
    const base = h === 1 ? "1 ticket a cada hora de live" : `1 ticket a cada ${numero(h)} horas de live`;
    return E.max_tickets_dia ? `${base} (até ${E.max_tickets_dia} por dia)` : base;
  };
  function resultadoPadrao() {
    if (verComo) return "Você está só olhando. Girar e trocar ficam desligados aqui.";
    if (!aberta()) return `A roleta abre ${diaSemana(E.inicio)}, ${dataBR(E.inicio)}. As horas de live a partir desse dia viram tickets.`;
    if (E.tickets < 1) return `Faça live para ganhar tickets: ${porHora()}. Eles chegam no dia seguinte, quando o Backstage atualiza.`;
    return "Aperte Girar para usar um ticket.";
  }

  const bonusInfo = () => E.bonus_hoje || E.bonus_proximo || null;
  function renderBonus() {
    const el = $("rl-bonus"), bn = bonusInfo();
    if (!el) return;
    if (!bn) { el.hidden = true; return; }
    const hoje = !!E.bonus_hoje;
    const [y, m, d] = String(E.hoje || "").split("-").map(Number), [by, bm, bd] = bn.dia.split("-").map(Number);
    const faltam = y ? Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(y, m - 1, d)) / 864e5) : null;
    const raroSaiu = rarosRestantes() === 0 && !bn.raros_extra;
    const icone = `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#1D0C30"/><path d="M20 6l3.6 7.6 8.3 1-6.1 5.7 1.6 8.2L20 24.4l-7.4 4.1 1.6-8.2-6.1-5.7 8.3-1z" fill="#FBD46A"/></svg>`;
    el.className = "rl-bonus" + (hoje ? " hoje" : "");
    el.innerHTML = `${icone}<div><b>${hoje ? `Hoje é dia de ${esc(bn.nome)}!` : `Dia ${dataBR(bn.dia)} tem ${esc(bn.nome)}${faltam === 1 ? " (é amanhã!)" : faltam > 1 ? ` (faltam ${faltam} dias)` : ""}`}</b>` +
      `<span>${esc(bn.descricao || "Chances maiores na roleta.")}${raroSaiu ? ` O prêmio raro ${natal ? "de Natal" : anoNovo ? "de fim de ano" : "do mês"} já saiu, então quem cair nele ganha ${E.moedas_raro_repetido} moedas.` : ""} ${hoje ? "Vale até 23h59 de hoje." : "Guarde seus tickets para girar nesse dia!"}</span></div>`;
    el.hidden = false;
  }

  function renderTopo() {
    $("rl-kicker").textContent = natal ? `Especial de Natal · até 31/12` : anoNovo ? `Especial de Ano Novo · até 31/12` : `Roleta de ${E.mes ? new Date(E.mes + "T12:00:00").toLocaleDateString("pt-BR", { month: "long" }) : ""}`;
    $("rl-titulo").textContent = natal ? "Roleta de Natal PATOX" : anoNovo ? `Roleta de Ano Novo ${new Date(E.mes + "T12:00:00").getFullYear() + 1}` : "Roleta PATOX";
    $("rl-sub").textContent = festa
      ? `Ganhe ${porHora()}, contando desde ${diaSemana(E.inicio)}, ${dataBR(E.inicio)}. As missões dão mais. Tudo zera no dia 1º de ${proxMes()}.`
      : `Ganhe ${porHora()}, mais os das missões. Tudo zera no dia 1º de ${proxMes()}.`;
    renderBonus();

    const rr = rarosRestantes(), chip = $("rl-raro");
    const presente = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="9" width="18" height="12" rx="2" fill="#D7263D"/><rect x="2" y="6" width="20" height="5" rx="1.5" fill="#E5384F"/><rect x="10.5" y="6" width="3" height="15" fill="#FBD46A"/><path d="M12 6C9 1 5 3 7.5 6M12 6c3-5 7-3 4.5 0" stroke="#FBD46A" stroke-width="2" fill="none"/></svg>`;
    const estrela = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#E0A21B"/><path d="M12 4.5l2.2 4.6 5 .6-3.7 3.4 1 5-4.5-2.5-4.5 2.5 1-5-3.7-3.4 5-.6z" fill="#5C3B00"/></svg>`;
    if (rr == null) {
      const saiu = new Set(E.raros_saidos || []);
      const livres = FATIAS.filter((s) => s.raro && !saiu.has(s.id)).map((s) => rotulo(s).toLowerCase());
      chip.innerHTML = livres.length ? `${estrela}Prêmios raros em jogo: ${esc(livres.join(", "))}` : `${estrela}Os prêmios raros do mês já saíram. Agora eles valem ${E.moedas_raro_repetido} moedas.`;
      chip.classList.toggle("saiu", !livres.length);
    } else {
      const bn = bonusInfo(), soNoDia = !!bn && FATIAS.filter((s) => s.raro).every((s) => chanceNormal(s) === 0);
      const meta = E.raro_so_com_meta ? " Só para quem bateu a meta do Backstage." : "";
      chip.innerHTML = rr > 0
        ? `${natal ? presente : estrela}${rr === 1 ? "1 prêmio raro" : rr + " prêmios raros"} em jogo ${soNoDia ? (E.bonus_hoje ? "hoje, só hoje!" : `só no dia ${dataBR(bn.dia)}, no ${esc(bn.nome)}.`) : natal ? "neste Natal." : anoNovo ? "neste fim de ano." : "neste mês."}${meta}`
        : `${natal ? presente : estrela}O prêmio raro ${natal ? "de Natal" : anoNovo ? "de fim de ano" : "do mês"} já saiu. Agora os prêmios raros valem ${E.moedas_raro_repetido} moedas.`;
      chip.classList.toggle("saiu", rr === 0);
    }
    chip.hidden = false;

    $("rl-tk").textContent = numero(E.tickets);
    $("rl-cn").textContent = numero(E.moedas);
    const info = $("rl-tkinfo");
    if (modoTeste()) info.innerHTML = "Modo teste: <b>99 tickets</b> de mentira para a equipe experimentar.";
    else if (!E.liberada) info.innerHTML = `As horas contam a partir de <b>${dataBR(E.inicio)}</b>. Os tickets aparecem no dia seguinte à live.`;
    else {
      const dados = E.ultima_data ? `Dados do Backstage até ${dataBR(E.ultima_data)}.` : "Ainda não chegaram dados novos do Backstage. Eles chegam 1 dia depois da live.";
      const teto = E.teto_ultimo_dia && E.ultima_data ? ` No dia ${dataBR(E.ultima_data)} você bateu o limite de ${E.max_tickets_dia} tickets do dia. Parabéns pela live!` : "";
      info.innerHTML = `<b>${numero(E.tickets_horas)}</b> de horas + <b>${numero(E.tickets_missoes)}</b> de missões − <b>${numero(E.giros)}</b> usados. Faltam <b>${horas(E.horas_proximo)}</b> de live para o próximo. ${dados}${teto}`;
    }

    $("rl-goalv").textContent = `Cofre: ${numero(E.moedas)} ${E.moedas === 1 ? "moeda" : "moedas"}`;
    const disp = ITENS.filter((it) => it.estoque_mes == null || modoTeste() || (E.estoque || {})[it.id] > 0).sort((a, b) => a.moedas - b.moedas);
    const prox = disp.find((it) => it.moedas > E.moedas);
    if (prox) { $("rl-goalt").textContent = `faltam ${numero(prox.moedas - E.moedas)} moedas para: ${prox.nome}`; $("rl-goalb").style.width = Math.max(3, Math.min(100, E.moedas / prox.moedas * 100)) + "%"; }
    else if (disp.length) { $("rl-goalt").textContent = "já dá para trocar por qualquer item da loja"; $("rl-goalb").style.width = "100%"; }
    else { $("rl-goalt").textContent = ""; $("rl-goalb").style.width = "0"; }

    const b = $("rl-spin");
    b.disabled = !podeGirar();
    b.textContent = busy ? "Girando…" : verComo ? "Só visualização" : !aberta() ? `Abre ${diaSemana(E.inicio)}, ${dataBR(E.inicio)}` : E.tickets < 1 ? "Sem tickets por enquanto" : "Girar (usa 1 ticket)";
    const s = $("rl-som"); s.textContent = som ? "Som: ligado" : "Som: desligado"; s.setAttribute("aria-pressed", String(som));

    const n = Number(E.sequencia || 0), k = Math.min(n, 7);
    $("rl-stk").textContent = plural(n, "dia", "dias");
    $("rl-stkm").textContent = !aberta() && !modoTeste() ? `· começa a contar em ${dataBR(E.inicio)}` : E.ultima_data ? `· até ${dataBR(E.ultima_data)}` : "";
    $("rl-dots").innerHTML = Array.from({ length: 7 }, (_, i) => `<i class="${i < k ? "on" : ""}">${i + 1}</i>`).join("");

    const nomeFatia = (id) => { const f = FATIAS.find((x) => x.id === id); return f ? f.nome : id; };
    $("rl-hist").innerHTML = HIST.length
      ? HIST.map((h) => h.raro && !h.convertido ? `<li class="g">${esc(nomeFatia(h.fatia_id))}</li>` : `<li>${numero(h.moedas)} moedas</li>`).join("")
      : "<li>Nenhum giro ainda</li>";
  }

  const MOEDINHA = `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="21" r="17" fill="#B07D0C"/><circle cx="20" cy="19" r="17" fill="#E0A21B"/><circle cx="20" cy="19" r="11" fill="none" stroke="#FBD46A" stroke-width="2.5"/></svg>`;
  const ESTRELA = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1l2.6 6 6.4.5-4.9 4.2 1.5 6.3L10 14.6 4.4 18l1.5-6.3L1 7.5 7.4 7z" fill="#5C3B00"/></svg>';
  function renderMural() {
    $("rl-mural").innerHTML = MURAL.length
      ? MURAL.slice(0, 6).map((w) => `<div class="rl-wcard${w.raro ? " g" : ""}"><span class="rl-wic${w.raro ? " g" : ""}">${w.raro ? ESTRELA : MOEDINHA}</span><div><b>@${esc(w.usuario)}</b><span>ganhou ${w.raro ? esc(w.nome) : numero(w.moedas) + " moedas"}</span><small>${esc(quando(w.criado_em))}</small></div></div>`).join("")
      : `<p class="rl-wvazio">Ainda ninguém ganhou 50 moedas ou mais neste mês. O primeiro nome do mural pode ser o seu!</p>`;
  }

  const TAGS = { gratis: "Grátis", pix: "Pix", equipamento: "Equipamento" };
  function renderLoja() {
    $("rl-loja-t").textContent = natal ? "Loja de Natal" : anoNovo ? "Loja de Ano Novo" : "Loja do mês";
    $("rl-loja-sub").textContent = "Troque suas moedas pelos prêmios abaixo. As moedas não são dinheiro e não são pagas no dia 10: elas só servem para trocar aqui na loja.";
    const mb = metaBase();
    const pagos = ITENS.filter((it) => it.tipo !== "gratis" && it.estoque_mes != null);
    const qtds = [...new Set(pagos.map((it) => Number(it.estoque_mes)))];
    const estoqueTxt = qtds.length === 1
      ? `Cada Pix e cada equipamento tem só ${qtds[0] === 1 ? "1 unidade" : qtds[0] + " unidades"} no mês para todos os streamers juntos.`
      : "Cada item mostra quantos ainda restam para todos os streamers juntos.";
    const como = [
      `<b>O estoque é da agência toda.</b> ${estoqueTxt} Quem trocar primeiro leva, e o estoque volta no dia 1.`,
      `<b>Cada pessoa pode pegar até ${moeda(E.limite_pagos)} por mês</b>, somando Pix e equipamentos. Exemplo: Pix de R$ 20 + Pix de R$ 10 = R$ 30.`,
    ];
    if (E.pagos_so_com_meta && mb) como.push(`<b>Pix e equipamentos são só para quem bateu a meta do Backstage</b> no mês (${mb.alvo} dias válidos e ${mb.alvo2} horas).`);
    if (ITENS.some((it) => it.id === "live")) como.push(`<b>A batalha oficial não tem limite:</b> dá para trocar quantas vezes quiser.`);
    como.push(`<b>Pix e equipamentos são entregues até o dia 10 de ${proxMes()}.</b>`);
    const info = [`<div class="rl-lojacomo"><h3>Como funciona a loja</h3><ul>${como.map((t) => `<li>${t}</li>`).join("")}</ul></div>`];
    if (modoTeste()) info.push(`<div>Modo teste: a loja não olha meta, limite nem estoque, e as trocas não viram pedido de verdade.</div>`);
    else {
      if (E.pagos_so_com_meta && mb) info.push(`<div>Sua meta do Backstage: <b>${plural(E.dias_mes || 0, "dia", "dias")}</b> e <b>${horas(E.horas_mes)}</b> de ${mb.alvo} dias e ${mb.alvo2} horas. ${E.meta_ok ? '<span class="ok">Meta batida!</span>' : ""}</div>`);
      info.push(`<div>Você já usou <b>${moeda(E.gasto_pagos)}</b> dos seus <b>${moeda(E.limite_pagos)}</b> deste mês.</div>`);
    }
    $("rl-lojainfo").innerHTML = info.join("");

    const temBatalha = ITENS.some((it) => it.id === "live");
    $("rl-explica").hidden = !temBatalha;
    if (temBatalha) $("rl-explica").innerHTML = `<h3>Como funciona a batalha oficial</h3>
      <p>A PATOX LIVE faz parte de um grupo oficial das agências do TikTok, onde muita gente procura batalha todos os dias. Por isso a gente consegue marcar a sua batalha oficial rapidinho, sem ficar esperando.</p>
      <p>Lá saem chamadas de batalha todo dia, com metas de diamantes e regras próprias de cada batalha. Trocou as moedas? A equipe te chama para combinar o dia, o horário e as regras.</p>`;
    $("rl-shop").innerHTML = ITENS.map((it) => {
      const pago = it.tipo !== "gratis";
      const resta = it.estoque_mes == null ? null : (E.estoque || {})[it.id];
      let txt = "Trocar", off = false;
      if (verComo) { txt = "Só visualização"; off = true; }
      else if (!aberta()) { txt = `Abre em ${dataBR(E.inicio)}`; off = true; }
      else if (!modoTeste() && pago && E.pagos_so_com_meta && !E.meta_ok) { txt = "Só com a meta do Backstage"; off = true; }
      else if (!modoTeste() && resta != null && resta <= 0) { txt = "Esgotado este mês"; off = true; }
      else if (E.moedas < it.moedas) { txt = `Faltam ${numero(it.moedas - E.moedas)} moedas`; off = true; }
      const est = resta == null ? "Sem limite" : resta > 0 ? `${resta === 1 ? "Resta 1" : "Restam " + resta} este mês (para todos)` : "Esgotado este mês";
      return `<div class="rl-item"><span class="rl-tag ${esc(it.tipo)}">${TAGS[it.tipo] || ""}</span><h3>${esc(it.nome)}</h3>${it.obs ? `<p>${esc(it.obs)}</p>` : ""}<div class="rl-price">${numero(it.moedas)} moedas</div><div class="rl-stock">${est}</div><button type="button" class="rl-buy" data-item="${esc(it.id)}"${off ? " disabled" : ""}>${esc(txt)}</button></div>`;
    }).join("");
  }

  function renderRegras() {
    const mb = metaBase();
    const raros = FATIAS.filter((s) => s.raro).map((s) => rotulo(s).toLowerCase());
    const listaRaros = raros.length > 1 ? raros.slice(0, -1).join(", ") + " ou " + raros[raros.length - 1] : raros.join("");
    const r = [];
    r.push(festa
      ? `As horas de live a partir de ${diaSemana(E.inicio)}, ${dataBR(E.inicio)}, viram tickets: ${porHora()}. As horas de antes não contam.`
      : `As horas de live do mês viram tickets: ${porHora()}.`);
    const bn = bonusInfo();
    if (bn) r.push(`Dia ${dataBR(bn.dia)} é ${esc(bn.nome)}. ${esc(bn.descricao || "Chances maiores na roleta.")} Vale para os giros feitos nesse dia, de 0h às 23h59.${E.limite_raros_total != null && !bn.raros_extra ? " O limite de prêmio raro do mês continua valendo." : ""}`);
    r.push("O Backstage do TikTok atualiza 1 dia depois. Por isso a live de hoje vira ticket amanhã.");
    r.splice(1, 0, { alerta: true, t: "<b>Proibido fazer live AFK para farmar tickets.</b> Live AFK é abrir a live e deixar rodando só para contar horas, sem você aparecer nem interagir com quem está assistindo. A equipe da PATOX vai acompanhar as lives, e quem for pego fazendo live AFK tem os tickets e as moedas zerados." });
    r.push("As missões dão tickets e moedas a mais e se completam sozinhas. Veja no botão Missões.");
    const soNoDia = !!bn && FATIAS.filter((s) => s.raro).every((s) => chanceNormal(s) === 0);
    const metaTxt = E.raro_so_com_meta && mb ? ` Ele é só para quem bateu a meta do Backstage no mês (${mb.alvo} dias válidos e ${mb.alvo2} horas).` : "";
    if (E.limite_raros_total != null) r.push(`Neste mês sai só ${E.limite_raros_total === 1 ? "1 prêmio raro" : E.limite_raros_total + " prêmios raros"} no total (${esc(listaRaros)}) para a ninhada toda${soNoDia ? `, e só no dia ${dataBR(bn.dia)} (${esc(bn.nome)})` : ""}.${metaTxt} Quem cair num prêmio raro ${E.raro_so_com_meta ? "sem a meta, ou " : ""}depois que ${E.limite_raros_total === 1 ? "ele saiu" : "eles saíram"}, ganha ${E.moedas_raro_repetido} moedas.`);
    else r.push(`Cada prêmio raro (${esc(listaRaros)}) sai no máximo ${E.limite_por_premio === 1 ? "1 vez" : E.limite_por_premio + " vezes"} por mês. Se já saiu, o giro vira ${E.moedas_raro_repetido} moedas.`);
    if (E.pagos_so_com_meta && mb) r.push(`Pix e equipamentos da loja são só para quem bateu a meta do Backstage no mês (${mb.alvo} dias válidos e ${mb.alvo2} horas).`);
    r.push(`Cada streamer pode trocar até ${moeda(E.limite_pagos)} em Pix e equipamentos por mês.`);
    r.push("Tudo zera no dia 1: tickets, moedas, missões e estoque da loja. Use suas moedas antes da virada!");
    r.push(`Prêmios raros, Pix e equipamentos são entregues até o dia 10 do mês seguinte (dia 10 de ${proxMes()}), igual às premiações do ranking. É que o TikTok só libera o pagamento das agências a partir do dia 5. A batalha oficial a equipe combina o dia com você.`);
    $("rl-regras").innerHTML = r.map((t) => typeof t === "string" ? `<li><span>${t}</span></li>` : `<li class="alerta"><span>${t.t}</span></li>`).join("");

    const ordem = [...FATIAS].sort((a, b) => b.chance - a.chance);
    const pr = FATIAS.filter((s) => s.raro).reduce((a, s) => a + chanceNormal(s), 0);
    const umEm = (p) => p > 0 ? `1 em ${numero(Math.round(1 / p))}` : "—";
    const celNormal = (s) => s.raro && chanceNormal(s) === 0 && bn ? `só dia ${dataBR(bn.dia)}` : pct(chanceNormal(s));
    const ch = bn && bn.chances;
    if (ch) {
      const cb = (s) => Number(ch[s.id] != null ? ch[s.id] : s.chance);
      const prb = FATIAS.filter((s) => s.raro).reduce((a, s) => a + cb(s), 0);
      const dia = E.bonus_hoje ? "Hoje" : `Dia ${dataBR(bn.dia)}`;
      $("rl-odds").innerHTML = `<thead><tr><th>Fatia</th><th class="n">Dia normal</th><th class="n rl-oddb">${dia}</th></tr></thead><tbody>` +
        ordem.map((s) => `<tr class="${s.raro ? "raro" : ""}"><td><span class="rl-dot" style="background:${s.cor}"></span>${esc(s.nome)}</td><td class="n">${celNormal(s)}</td><td class="n rl-oddb">${pct(cb(s))}</td></tr>`).join("") +
        `<tr class="raro"><td>Algum prêmio raro</td><td class="n">${pr > 0 ? `${pct(pr)}<br><small>${umEm(pr)}</small>` : `só dia ${dataBR(bn.dia)}`}</td><td class="n rl-oddb">${pct(prb)}<br><small>${umEm(prb)}</small></td></tr></tbody>`;
    } else {
      $("rl-odds").innerHTML = `<thead><tr><th>Fatia</th><th class="n">Chance</th><th class="n">Sai em média</th></tr></thead><tbody>` +
        ordem.map((s) => `<tr class="${s.raro ? "raro" : ""}"><td><span class="rl-dot" style="background:${s.cor}"></span>${esc(s.nome)}</td><td class="n">${pct(chanceNormal(s))}</td><td class="n">${umEm(chanceNormal(s))}</td></tr>`).join("") +
        `<tr class="raro"><td>Algum prêmio raro</td><td class="n">${pct(pr)}</td><td class="n">${umEm(pr)}</td></tr></tbody>`;
    }
  }

  // ---------- missões ----------
  const GRUPOS = [
    ["diaria", "Diárias", "Cada uma vale uma vez por dia de live."],
    ["semanal", "Semanais", "De segunda a domingo. Semana cortada pelo começo ou fim do mês tem meta menor."],
    ["mensal", "Metas do Backstage no mês", "Valem uma vez no mês, quando você bate a meta."],
  ];
  const valor = (regra, v) => /horas/.test(regra) ? horas(v) : numero(v);
  const unidade = (regra, v) => {
    if (/horas/.test(regra)) return horas(v);
    if (/batalhas/.test(regra)) return plural(Number(v), "batalha", "batalhas");
    if (/seguidores/.test(regra)) return plural(Number(v), "seguidor", "seguidores");
    return plural(Number(v), "dia", "dias");
  };
  function renderMissoes() {
    let abertas = 0;
    const ms = E.missoes || [];
    $("rl-mlist").innerHTML = GRUPOS.map(([g, titulo, desc]) => {
      const itens = ms.filter((m) => m.grupo === g);
      if (!itens.length) return "";
      return `<div class="rl-mgroup"><h3>${titulo}</h3><p>${desc}</p>` + itens.map((m) => {
        const premio = m.tickets > 0 ? `+${plural(m.tickets, "ticket", "tickets")}` : `+${numero(m.moedas)} moedas`;
        let feita = false, pg = "", barra = null;
        const p = m.progresso;
        if (g === "mensal") {
          feita = m.vezes >= 1;
          if (p) { pg = `Você: ${plural(p.dias, "dia", "dias")} de ${m.alvo} · ${horas(p.horas)} de ${m.alvo2}h`; barra = Math.min(p.dias / m.alvo, p.horas / (m.alvo2 || 1)); }
          if (!feita) abertas++;
        } else if (g === "semanal") {
          const alvo = m.alvo_semana != null ? Number(m.alvo_semana) : m.alvo;
          if (p != null) { feita = Number(p) >= alvo; pg = `Esta semana: ${valor(m.regra, p)} de ${unidade(m.regra, alvo)}${alvo < m.alvo ? " (semana curta)" : ""}`; barra = Number(p) / alvo; }
          else if (!aberta()) pg = `Começa a contar em ${dataBR(E.inicio)}.`;
          if (!feita) abertas++;
        } else {
          if (p != null && E.ultima_data) {
            feita = Number(p) >= m.alvo;
            pg = m.regra === "dia_valido" ? `Dia ${dataBR(E.ultima_data)}: ${feita ? "live válida" : "sem live válida"}` : `Dia ${dataBR(E.ultima_data)}: ${valor(m.regra, p)} de ${unidade(m.regra, m.alvo)}`;
            if (m.regra !== "dia_valido") barra = Number(p) / m.alvo;
          }
        }
        const vezes = g !== "mensal" && m.vezes > 0 ? `<span class="rl-vezes">${m.vezes}× no mês</span>` : "";
        return `<div class="rl-mis${feita ? " done" : ""}"><span class="rl-mico" aria-hidden="true">${feita ? "✓" : "•"}</span><div class="txt"><b>${esc(m.nome)}</b><span class="rw">${premio}${feita ? " · feita" : ""}</span>${pg ? `<div class="pg">${esc(pg)}</div>` : ""}${barra != null ? `<div class="rl-bar"><i style="width:${Math.max(3, Math.min(100, barra * 100)).toFixed(0)}%"></i></div>` : ""}</div>${vezes}</div>`;
      }).join("") + "</div>";
    }).join("");
    $("rl-mbadge").textContent = abertas || "";
  }

  function renderAviso() {
    const a = $("rl-aviso");
    if (verComo) { a.className = "rl-aviso"; a.textContent = `Você está vendo a roleta como @${E.usuario || verComo}. Girar e trocar ficam desligados aqui.`; a.hidden = false; return; }
    if (E.admin) {
      const situ = E.bloqueada
        ? "Roleta <b>bloqueada</b>: os streamers não veem a aba Roleta."
        : E.liberada ? "Roleta <b>liberada</b> para os streamers."
        : `Roleta liberada, mas os streamers só conseguem girar a partir de ${diaSemana(E.inicio)}, ${dataBR(E.inicio)}.`;
      a.className = "rl-aviso is-teste";
      a.innerHTML = `<span>${modoTeste() ? "Modo teste da equipe: seus giros e trocas não contam para ninguém. " : ""}${situ}</span>` +
        `<button type="button" id="rl-bloq" class="${E.bloqueada ? "liberar" : ""}">${E.bloqueada ? "Liberar para os streamers" : "Bloquear a roleta"}</button>`;
      a.hidden = false; return;
    }
    if (E.penalidade) {
      a.className = "rl-aviso is-erro";
      a.textContent = `Seus tickets e moedas foram zerados em ${new Date(E.penalidade.em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Bahia" })} por ${String(E.penalidade.motivo || "Live AFK").replace(/^Live /, "live ")}. As próximas lives de verdade voltam a contar normalmente.`;
      a.hidden = false; return;
    }
    a.hidden = true;
  }

  function render() {
    renderAviso(); renderTopo(); renderMural(); renderLoja(); renderMissoes();
    if (!busy && !$("rl-result").dataset.fixo) setResult(resultadoPadrao());
  }

  // ---------- giro ----------
  async function girar() {
    if (!podeGirar()) return;
    busy = true; prepararSom();
    delete $("rl-result").dataset.fixo;
    renderTopo(); setResult("Girando…");
    let g;
    try {
      const { data, error } = await sb.rpc("roleta_girar");
      if (error) throw error;
      g = data;
    } catch (e) {
      busy = false;
      setResult(erroTexto(e), "erro");
      $("rl-result").dataset.fixo = "1";
      await atualizar();
      return;
    }
    const s = FATIAS.find((x) => x.id === g.fatia) || FATIAS[0];
    const mg = Math.min(1.5, s.deg * .2);
    const a = s.a0 + mg + Math.random() * (s.deg - 2 * mg);
    const delta = ((-a - rot) % 360 + 360) % 360;
    rot = rot + 360 * (reduce ? 1 : 5) + delta;
    $("rl-rot").style.transform = `rotate(${rot}deg)`;
    if (!modoTeste()) E.tickets = Math.max(0, E.tickets - 1);
    renderTopo();
    setTimeout(() => terminar(g, s), DUR + 60);
  }

  function terminar(g, s) {
    const teste = g.teste ? " (Teste da equipe: não vale de verdade.)" : "";
    let nivel, pop;
    if (g.raro && !g.convertido) {
      nivel = "ouro";
      pop = [s.id, 0, natal ? "Prêmio raro de Natal!" : anoNovo ? "Prêmio raro de Ano Novo!" : "Prêmio raro!", `Você ganhou um ${s.nome}`, `A entrega é até o dia 10 de ${proxMes()}. A equipe da PATOX fala com você para combinar.` + teste];
      setResult(`Prêmio raro! Você ganhou: ${s.nome}`, "win");
    } else {
      E.moedas = Number(E.moedas) + Number(g.moedas);
      if (g.convertido) {
        nivel = "grande";
        const semMeta = g.motivo === "sem_meta";
        const porque = semMeta ? "o prêmio raro é só para quem bateu a meta do Backstage no mês"
          : E.limite_raros_total != null ? `o prêmio raro ${natal ? "de Natal" : anoNovo ? "de fim de ano" : "do mês"} já saiu` : `o ${s.nome} deste mês já foi sorteado`;
        pop = ["moeda", g.moedas, "Parabéns!", `Você ganhou ${numero(g.moedas)} moedas`, `Caiu no ${s.nome}, mas ${porque}. Então este giro virou ${numero(g.moedas)} moedas.${semMeta ? " Bata a meta para concorrer!" : ""}` + teste];
        setResult(`Caiu no ${s.nome}, mas ${porque}: virou +${numero(g.moedas)} moedas.`);
      } else {
        nivel = g.moedas >= 100 ? "grande" : g.moedas >= 20 ? "medio" : "pequeno";
        pop = ["moeda", g.moedas, natal ? "Feliz Natal!" : anoNovo ? `Feliz ${new Date(E.mes + "T12:00:00").getFullYear() + 1}!` : "Parabéns!", `Você ganhou ${numero(g.moedas)} moedas`, `Agora você tem ${numero(E.moedas)} moedas para trocar na loja.` + teste];
        setResult(`+${numero(g.moedas)} moedas`);
      }
    }
    $("rl-result").dataset.fixo = "1";
    busy = false;
    bump();
    renderTopo();
    comemorar(nivel, pop);
    atualizar();
  }

  // ---------- comemoração ----------
  const grade = (x, y) => [-7, 0, 7].flatMap((dx) => [-7, 0, 7].map((dy) => `<circle cx="${x + dx}" cy="${y + dy}" r="2.2" fill="#DCCBF1"/>`)).join("");
  const arteMoeda = (n) => `<svg viewBox="0 0 200 200" aria-hidden="true"><ellipse cx="100" cy="186" rx="58" ry="8" fill="rgba(29,12,48,.18)"/><circle cx="100" cy="98" r="80" fill="#B07D0C"/><circle cx="100" cy="90" r="80" fill="#E0A21B"/><circle cx="100" cy="90" r="63" fill="none" stroke="#FBD46A" stroke-width="5"/><path d="M50 62A63 63 0 0 1 118 28" fill="none" stroke="#FFF3C4" stroke-width="7" stroke-linecap="round"/><text x="100" y="${n >= 100 ? 102 : 106}" text-anchor="middle" style="font:800 ${n >= 100 ? 44 : 54}px Unbounded,sans-serif;fill:#5C3B00">${n}</text><text x="100" y="134" text-anchor="middle" style="font:700 15px Figtree,sans-serif;fill:#5C3B00">moedas</text></svg>`;
  const ARTE = {
    ring: `<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="76" r="74" fill="#FFF3C4" opacity=".7"/><circle cx="100" cy="76" r="56" fill="none" stroke="#1D0C30" stroke-width="18"/><circle cx="100" cy="76" r="56" fill="none" stroke="#FFFFFF" stroke-width="9"/><circle cx="100" cy="76" r="56" fill="none" stroke="#FBD46A" stroke-width="3" stroke-dasharray="2 6"/><rect x="87" y="52" width="26" height="46" rx="6" fill="#2B1446"/><rect x="90" y="56" width="20" height="36" rx="3" fill="#B08CE8"/><rect x="96" y="132" width="8" height="30" fill="#2B1446"/><path d="M100 160L68 194M100 160L132 194M100 160V196" stroke="#2B1446" stroke-width="6" stroke-linecap="round"/></svg>`,
    mic: `<svg viewBox="0 0 200 200" aria-hidden="true"><ellipse cx="100" cy="184" rx="72" ry="8" fill="rgba(29,12,48,.15)"/><rect x="44" y="40" width="30" height="22" rx="6" fill="#1D0C30"/><rect x="30" y="56" width="58" height="98" rx="16" fill="#2B1446"/><circle cx="59" cy="90" r="19" fill="#5E22A6"/>${grade(59, 90)}<rect x="47" y="130" width="24" height="6" rx="3" fill="#E91E56"/><rect x="126" y="40" width="30" height="22" rx="6" fill="#1D0C30"/><rect x="112" y="56" width="58" height="98" rx="16" fill="#2B1446"/><circle cx="141" cy="90" r="19" fill="#5E22A6"/>${grade(141, 90)}<rect x="129" y="130" width="24" height="6" rx="3" fill="#E91E56"/></svg>`,
    gimbal: `<svg viewBox="0 0 200 200" aria-hidden="true"><ellipse cx="100" cy="190" rx="40" ry="7" fill="rgba(29,12,48,.15)"/><path d="M100 112V100H164V68" fill="none" stroke="#2B1446" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><circle cx="164" cy="68" r="12" fill="#5E22A6"/><rect x="30" y="44" width="122" height="52" rx="10" fill="#1D0C30"/><rect x="36" y="50" width="110" height="40" rx="6" fill="#B08CE8"/><rect x="80" y="38" width="24" height="64" rx="6" fill="#4E3F63"/><circle cx="100" cy="112" r="14" fill="#5E22A6"/><rect x="84" y="118" width="32" height="70" rx="14" fill="#2B1446"/><circle cx="100" cy="138" r="7" fill="#E91E56"/><rect x="94" y="152" width="12" height="20" rx="6" fill="#5E22A6"/></svg>`,
  };
  let focoAntes = null;
  function mostrar(tipo, n, k, titulo, p) {
    $("rl-part").innerHTML = tipo === "moeda" ? arteMoeda(n) : (ARTE[tipo] || arteMoeda(0));
    $("rl-pcard").className = "rl-pcard" + (tipo === "moeda" ? "" : " raro");
    $("rl-pk").textContent = k; $("rl-pt").textContent = titulo; $("rl-pp").textContent = p;
    focoAntes = document.activeElement;
    $("rl-pop").hidden = false; $("rl-pclose").focus();
  }
  function esconder() {
    if ($("rl-pop").hidden) return;
    $("rl-pop").hidden = true;
    (focoAntes && focoAntes.isConnected && !focoAntes.disabled ? focoAntes : $("rl-spin")).focus?.();
  }
  let fxRaf = 0;
  function confete(tipo, qtd, oy) {
    if (reduce) return;
    const fx = $("rl-fx"), dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    fx.width = W * dpr; fx.height = H * dpr; fx.hidden = false;
    const ctx = fx.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cores = tipo === "ouro" ? ["#E0A21B", "#FBD46A", "#FFF3C4", "#B07D0C", "#F5C451"] : natal ? ["#D7263D", "#2BB061", "#FBD46A", "#FFFFFF", "#E91E56", "#B08CE8"] : anoNovo ? ["#FBD46A", "#E0A21B", "#FFFFFF", "#E91E56", "#B08CE8", "#5E22A6"] : ["#E91E56", "#5E22A6", "#B08CE8", "#E0A21B", "#3FA7D6", "#7ED6A0"];
    const ps = Array.from({ length: qtd }, (_, i) => { const b = i % 2 === 0; return { x: b ? W / 2 + (Math.random() - .5) * 90 : Math.random() * W, y: b ? (oy ?? H * .45) : -20 - Math.random() * H * .3, vx: b ? (Math.random() - .5) * 13 : (Math.random() - .5) * 2, vy: b ? -7 - Math.random() * 8 : 2 + Math.random() * 3, r: Math.random() * 6.28, vr: (Math.random() - .5) * .3, s: 6 + Math.random() * 6, c: cores[i % cores.length], red: tipo === "ouro" && i % 3 === 0 }; });
    const t0 = performance.now();
    cancelAnimationFrame(fxRaf);
    const passo = (t) => {
      const el = t - t0; ctx.clearRect(0, 0, W, H);
      const al = el > 2200 ? Math.max(0, 1 - (el - 2200) / 600) : 1;
      for (const p of ps) {
        p.vy += .15; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.globalAlpha = al; ctx.fillStyle = p.c;
        if (p.red) { ctx.beginPath(); ctx.arc(0, 0, p.s * .6, 0, 6.28); ctx.fill(); } else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (el < 2800) fxRaf = requestAnimationFrame(passo); else { ctx.clearRect(0, 0, W, H); fx.hidden = true; }
    };
    fxRaf = requestAnimationFrame(passo);
  }
  function patoCorrendo() {
    if (reduce) return;
    const d = $("rl-duck"); d.hidden = false; d.classList.remove("go"); void d.offsetWidth; d.classList.add("go");
  }
  let mergT = 0;
  function patoMergulho() {
    if (reduce) return;
    const d = $("rl-dive"); d.hidden = false; d.classList.remove("go"); void d.offsetWidth; d.classList.add("go");
    setTimeout(() => confete("ouro", 260, innerHeight - 70), 1150);
    clearTimeout(mergT); mergT = setTimeout(() => { d.hidden = true; d.classList.remove("go"); }, 3400);
  }
  function bump() { const v = $("rl-vault"); v.classList.remove("bump"); void v.offsetWidth; v.classList.add("bump"); }
  function comemorar(nivel, pop) {
    mostrar(...pop); somPremio(nivel);
    if (nivel === "medio") confete("cor", 90);
    if (nivel === "grande") { confete("cor", 160); patoCorrendo(); }
    if (nivel === "ouro") { patoMergulho(); try { navigator.vibrate && navigator.vibrate([200, 80, 200, 80, 450]); } catch (_) {} }
  }

  // ---------- som ----------
  let actx = null, qBuf = null, qCarregando = false;
  function audio() {
    try {
      if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; actx = new AC(); }
      if (actx.state === "suspended") actx.resume();
      return actx;
    } catch (_) { return null; }
  }
  function carregarQuack() {
    const a = audio(); if (!a || qBuf || qCarregando) return; qCarregando = true;
    fetch(QUACK).then((r) => r.arrayBuffer()).then((b) => new Promise((ok, falha) => a.decodeAudioData(b, ok, falha))).then((buf) => { qBuf = buf; }).catch(() => {}).finally(() => { qCarregando = false; });
  }
  function prepararSom() { if (som) { audio(); carregarQuack(); } }
  function quack(em, tom) {
    const a = audio(); if (!a || !qBuf) return;
    try { const s = a.createBufferSource(); s.buffer = qBuf; s.playbackRate.value = tom || 1; s.connect(a.destination); s.start(a.currentTime + (em || 0)); } catch (_) {}
  }
  function sino(em) {
    const a = audio(); if (!a) return;
    try {
      [784, 988, 1319, 1568].forEach((hz, i) => {
        const t = a.currentTime + em + i * .11, o = a.createOscillator(), g = a.createGain();
        o.type = "triangle"; o.frequency.value = hz;
        g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.3, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .35);
        o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + .4);
      });
    } catch (_) {}
  }
  function somPremio(nivel) {
    if (!som) return;
    if (nivel === "ouro") { quack(0, 1); quack(.38, 1.06); quack(.76, 1.12); sino(1.15); }
    else if (nivel === "grande") { quack(0, 1); quack(.38, 1.06); }
    else quack(0, 1);
  }

  // ---------- loja ----------
  function confirmarAcao(titulo, texto, botao) {
    const dlg = $("rl-confirma");
    $("rl-c-t").textContent = titulo;
    $("rl-c-p").textContent = texto;
    $("rl-c-ok").textContent = botao;
    dlg.returnValue = "";
    dlg.showModal();
    return new Promise((ok) => dlg.addEventListener("close", () => ok(dlg.returnValue === "sim"), { once: true }));
  }
  function confirmarTroca(it) {
    return confirmarAcao(`Trocar por ${it.nome}?`,
      `Você vai usar ${numero(it.moedas)} das suas ${numero(E.moedas)} moedas.` + (modoTeste() ? " (Modo teste.)" : it.tipo === "gratis" ? " A equipe da PATOX fala com você para combinar o dia." : ` A entrega é até o dia 10 de ${proxMes()}.`),
      "Trocar");
  }

  // ---------- bloquear / liberar (só a equipe) ----------
  async function alternarBloqueio(btn) {
    const bloquear = !E.bloqueada;
    const ok = await confirmarAcao(
      bloquear ? "Bloquear a roleta?" : "Liberar a roleta para os streamers?",
      bloquear ? "A aba Roleta some do menu de todo mundo e os streamers não conseguem girar nem trocar moedas até você liberar de novo. Você continua podendo testar por aqui."
               : "A aba Roleta aparece no menu de todos os streamers com login. Se for a primeira vez no mês, as horas de live passam a contar a partir de hoje.",
      bloquear ? "Bloquear" : "Liberar agora");
    if (!ok) return;
    btn.disabled = true;
    const { data, error } = await sb.rpc("roleta_definir_bloqueio", { p_bloquear: bloquear });
    if (error) { btn.disabled = false; toast("Não deu para salvar. Tente de novo.", true); return; }
    toast(bloquear ? "Roleta bloqueada. A aba sumiu do menu." : data && data.inicio_mudou ? "Roleta liberada! As horas contam a partir de hoje." : "Roleta liberada para os streamers!");
    if (data && data.inicio_mudou) location.reload();
    document.querySelectorAll("[data-nav-roleta]").forEach((l) => { l.hidden = bloquear; });
    await atualizar();
  }
  async function trocar(id, btn) {
    const it = ITENS.find((x) => x.id === id);
    if (!it || verComo) return;
    if (!(await confirmarTroca(it))) return;
    btn.disabled = true; btn.textContent = "Trocando…";
    const st = $("rl-status");
    const { error } = await sb.rpc("loja_trocar", { p_item: id });
    if (error) {
      st.style.color = "var(--error)"; st.textContent = erroTexto(error);
    } else {
      st.style.color = ""; st.textContent = `Pronto! Você trocou ${numero(it.moedas)} moedas por: ${it.nome}. ${modoTeste() ? "(Modo teste.)" : it.tipo === "gratis" ? "A equipe da PATOX vai falar com você para combinar o dia." : `A entrega é até o dia 10 de ${proxMes()}.`}`;
      toast("Troca feita! O pedido foi para a equipe.");
      if (som) { prepararSom(); setTimeout(() => quack(0, 1.05), 150); }
    }
    await atualizar();
  }

  // ---------- gaveta ----------
  function abrirGaveta() { $("rl-drawer").hidden = false; $("rl-dback").hidden = false; $("rl-menu").setAttribute("aria-expanded", "true"); $("rl-dclose").focus(); }
  function fecharGaveta() { if ($("rl-drawer").hidden) return; $("rl-drawer").hidden = true; $("rl-dback").hidden = true; $("rl-menu").setAttribute("aria-expanded", "false"); $("rl-menu").focus(); }

  // ---------- início ----------
  montarRoleta();
  cenario();
  neve();
  renderRegras();
  render();

  $("rl-spin").addEventListener("click", girar);
  $("rl-aviso").addEventListener("click", (e) => { const b = e.target.closest("#rl-bloq"); if (b && !b.disabled) alternarBloqueio(b); });
  $("rl-som").addEventListener("click", () => {
    som = !som;
    try { localStorage.setItem("patox-roleta-som", som ? "1" : "0"); } catch (_) {}
    if (som) { prepararSom(); setTimeout(() => quack(0, 1), 300); }
    renderTopo();
  });
  $("rl-shop").addEventListener("click", (e) => { const b = e.target.closest("button[data-item]"); if (b && !b.disabled) trocar(b.dataset.item, b); });
  $("rl-pclose").addEventListener("click", esconder);
  $("rl-pop").addEventListener("click", (e) => { if (e.target === $("rl-pop")) esconder(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!$("rl-pop").hidden) esconder(); else fecharGaveta(); } });
  $("rl-menu").addEventListener("click", abrirGaveta);
  $("rl-openm").addEventListener("click", abrirGaveta);
  $("rl-dclose").addEventListener("click", fecharGaveta);
  $("rl-dback").addEventListener("click", fecharGaveta);
  $("rl-duck").addEventListener("animationend", (e) => { if (e.animationName === "rl-run") { const d = $("rl-duck"); d.hidden = true; d.classList.remove("go"); } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !busy) atualizar(); });
  // virou o dia (horário da Bahia) com a página aberta: recarrega a página para montar a roleta, as chances e os tickets do dia novo
  const hojeBahia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  setInterval(() => { if (E && E.hoje && !busy && !document.hidden && hojeBahia() !== E.hoje) location.reload(); }, 30000);

  // ver a animação do prêmio raro sem girar (só a equipe, no modo teste)
  if (modoTeste() && !verComo) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "rl-btn"; b.textContent = "Ver animação de prêmio raro";
    b.addEventListener("click", () => {
      if (busy) return; busy = true; prepararSom();
      const raros = FATIAS.filter((s) => s.raro), s = raros[Math.floor(Math.random() * raros.length)];
      const a = (s.a0 + s.a1) / 2, delta = ((-a - rot) % 360 + 360) % 360;
      $("rl-stage").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      setTimeout(() => {
        rot = rot + 360 * (reduce ? 1 : 5) + delta; $("rl-rot").style.transform = `rotate(${rot}deg)`; renderTopo();
        setTimeout(() => { busy = false; renderTopo(); comemorar("ouro", [s.id, 0, natal ? "Prêmio raro de Natal!" : anoNovo ? "Prêmio raro de Ano Novo!" : "Prêmio raro!", `Você ganhou um ${s.nome}`, "Demonstração: nada foi sorteado nem registrado."]); }, DUR + 60);
      }, reduce ? 0 : 600);
    });
    document.querySelector(".rl-acts").appendChild(b);
  }
})();
