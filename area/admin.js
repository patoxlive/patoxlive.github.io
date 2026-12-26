/* PATOX LIVE — Painel da equipe */
(async function () {
  const { sb, ICONES, SUPABASE_URL, SUPABASE_KEY, esc, duracaoTexto, toast, exigirLogin, montarMenu, mesISO, nomeMes, numero, moeda, ligaPara, situacao, seloLiga } = window.PATOX;
  const auth = await exigirLogin({ admin: true });
  if (!auth) return;
  const { perfil } = auth;
  montarMenu(perfil);
  document.getElementById("app").hidden = false;

  const $ = (id) => document.getElementById(id);
  const LIMITE_MB = 50;
  const AREA_URL = new URL("./", location.href).href;

  // ---------- Abas ----------
  const abas = { streamers: $("t-streamers"), aulas: $("t-aulas"), ranking: $("t-ranking"), fechamento: $("t-fechamento"), roleta: $("t-roleta") };
  function abrirAba(nome) {
    for (const [k, b] of Object.entries(abas)) {
      const on = k === nome;
      b.setAttribute("aria-selected", String(on));
      $("tab-" + k).hidden = !on;
    }
    try { localStorage.setItem("patox-admin-aba", nome); } catch (_) {}
    const t = abas[nome], barra = t && t.parentElement;
    if (barra && barra.scrollWidth > barra.clientWidth) barra.scrollLeft = t.offsetLeft - (barra.clientWidth - t.offsetWidth) / 2;
  }
  abas.streamers.addEventListener("click", () => abrirAba("streamers"));
  abas.aulas.addEventListener("click", () => abrirAba("aulas"));
  abas.ranking.addEventListener("click", () => abrirAba("ranking"));
  abas.fechamento.addEventListener("click", () => { abrirAba("fechamento"); carregarFechamento(); });
  abas.roleta.addEventListener("click", () => { abrirAba("roleta"); carregarRoleta(); });
  try { const a = localStorage.getItem("patox-admin-aba"); if (a && abas[a]) abrirAba(a); } catch (_) {}

  // ---------- Confirmação ----------
  function confirmar({ titulo, texto, botao = "Confirmar", perigo = false, campo = null }) {
    const dlg = $("dlg-confirma");
    $("c-titulo").textContent = titulo;
    $("c-texto").textContent = texto || "";
    const ok = $("c-ok");
    ok.textContent = botao;
    ok.className = "btn btn--sm " + (perigo ? "btn--danger" : "btn--primary");
    $("c-campo").hidden = !campo;
    if (campo) { $("c-label").textContent = campo.label; $("c-input").value = campo.valor || ""; }
    dlg.returnValue = "";
    dlg.showModal();
    if (campo) setTimeout(() => $("c-input").select(), 30);
    return new Promise((res) => {
      dlg.addEventListener("close", function f() {
        dlg.removeEventListener("close", f);
        if (dlg.returnValue !== "sim") return res(null);
        res(campo ? $("c-input").value : true);
      });
    });
  }

  async function chamar(corpo) {
    const { data, error } = await sb.functions.invoke("admin-usuarios", { body: corpo });
    if (error) {
      let msg = "Algo deu errado. Tente de novo.";
      try { const j = await error.context.json(); if (j?.erro) msg = j.erro; } catch (_) {}
      throw new Error(msg);
    }
    if (data?.erro) throw new Error(data.erro);
    return data;
  }

  function gerarSenha() {
    const a = "abcdefghjkmnpqrstuvwxyz23456789";
    const r = crypto.getRandomValues(new Uint32Array(6));
    return "pato" + Array.from(r, (n) => a[n % a.length]).join("");
  }

  // ---------- Streamers ----------
  $("n-senha").value = gerarSenha();
  $("n-gerar").addEventListener("click", () => { $("n-senha").value = gerarSenha(); });

  $("form-novo").addEventListener("submit", async (e) => {
    e.preventDefault();
    const erro = $("n-erro"), btn = $("n-btn");
    erro.hidden = true;
    const nome = $("n-nome").value.trim();
    const login = $("n-login").value.trim().toLowerCase().replace(/^@/, "");
    const senha = $("n-senha").value;
    const papel = $("n-papel").value;
    if (!nome || !login || senha.length < 6) {
      erro.textContent = "Preencha nome, usuário e uma senha com pelo menos 6 caracteres.";
      erro.hidden = false; return;
    }
    btn.disabled = true; btn.textContent = "Cadastrando…";
    try {
      await chamar({ acao: "criar", nome, login, senha, papel, criador_id: $("n-criador").value || undefined });
      mostrarMensagem(nome, login, senha);
      $("form-novo").reset();
      $("n-criador").value = "";
      $("n-dica-tt").hidden = true;
      carregarRanking();
      $("n-senha").value = gerarSenha();
      toast(`${nome.split(" ")[0]} foi cadastrado(a)!`);
      carregarStreamers();
    } catch (err) {
      erro.textContent = err.message; erro.hidden = false;
    } finally {
      btn.disabled = false; btn.textContent = "Cadastrar";
    }
  });

  function mostrarMensagem(nome, login, senha) {
    const pn = nome.split(" ")[0];
    $("msg-texto").value =
`Oi, ${pn}! Tudo bem? 💜

Seu acesso à Área do Streamer da PATOX LIVE está liberado! Lá você vai encontrar as aulas que preparamos para você evoluir nas suas lives.

🔗 Acesse: ${AREA_URL}
👤 Usuário: ${login}
🔑 Senha: ${senha}

Dica: depois de entrar, você pode trocar a senha clicando no seu nome, lá no topo.

As aulas vão liberando uma por uma: é só assistir até o final para destravar a próxima. Qualquer dúvida, chama a gente aqui! 🐣`;
    $("msg-pronta").hidden = false;
    $("msg-pronta").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  $("msg-copiar").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("msg-texto").value); }
    catch (_) { $("msg-texto").select(); document.execCommand("copy"); }
    toast("Mensagem copiada! É só colar no WhatsApp.");
  });

  let totalAulasPublicadas = 0;
  async function carregarStreamers() {
    const [p, pr, au] = await Promise.all([
      sb.from("profiles").select("id, nome, login, papel, ativo, criado_em").order("criado_em", { ascending: false }),
      sb.from("progresso").select("user_id, aula_id, concluida_em").not("concluida_em", "is", null),
      sb.from("aulas").select("id, publicado, modulos!inner(publicado)").eq("publicado", true).eq("modulos.publicado", true),
    ]);
    const alvo = $("lista-streamers");
    if (p.error) { alvo.innerHTML = '<div class="card__body"><div class="alert alert--erro">Não foi possível carregar a lista.</div></div>'; return; }
    const validas = new Set((au.data || []).map((a) => a.id));
    totalAulasPublicadas = validas.size;
    const feitas = new Map();
    for (const r of pr.data || []) if (validas.has(r.aula_id)) feitas.set(r.user_id, (feitas.get(r.user_id) || 0) + 1);

    const streamers = p.data.filter((x) => x.papel === "streamer").length;
    $("contagem").textContent = `${streamers} streamer${streamers === 1 ? "" : "s"}`;

    if (!p.data.length) { alvo.innerHTML = '<div class="card__body muted">Ninguém cadastrado ainda.</div>'; return; }
    alvo.innerHTML = `
      <table class="tabela">
        <thead><tr><th>Nome</th><th>Usuário</th><th>Progresso</th><th>Situação</th><th><span class="visually-hidden">Ações</span></th></tr></thead>
        <tbody>
          ${p.data.map((u) => {
            const eu = u.id === perfil.id;
            const n = feitas.get(u.id) || 0;
            const pct = totalAulasPublicadas ? Math.round((n / totalAulasPublicadas) * 100) : 0;
            return `<tr>
              <td><strong>${esc(u.nome)}</strong>${u.papel === "admin" ? ' <span class="chip">Equipe</span>' : ""}</td>
              <td class="muted">${esc(u.login)}</td>
              <td>${u.papel === "admin" ? '<span class="muted">—</span>' : `<span class="mini-meter"><span class="mini-meter__bar"><span style="width:${pct}%"></span></span>${n}/${totalAulasPublicadas}</span>`}</td>
              <td>${u.ativo ? '<span class="chip chip--ok">Ativo</span>' : '<span class="chip chip--live">Pausado</span>'}</td>
              <td><div class="tabela__acoes">
                <button class="btn btn--outline btn--sm" data-acao="senha" data-id="${u.id}" data-nome="${esc(u.nome)}" data-login="${esc(u.login)}">Nova senha</button>
                ${eu ? "" : `<button class="btn btn--outline btn--sm" data-acao="status" data-id="${u.id}" data-nome="${esc(u.nome)}" data-ativo="${u.ativo}">${u.ativo ? "Pausar" : "Reativar"}</button>
                <button class="btn btn--danger btn--sm" data-acao="excluir" data-id="${u.id}" data-nome="${esc(u.nome)}">Excluir</button>`}
              </div></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>`;
  }

  $("lista-streamers").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-acao]");
    if (!b) return;
    const { acao, id, nome } = b.dataset;
    try {
      if (acao === "senha") {
        const nova = await confirmar({ titulo: `Nova senha para ${nome}`, texto: "Envie a nova senha para a pessoa depois de salvar.", botao: "Salvar senha", campo: { label: "Nova senha", valor: gerarSenha() } });
        if (nova == null) return;
        if (nova.length < 6) { toast("A senha precisa ter pelo menos 6 caracteres.", true); return; }
        await chamar({ acao: "senha", id, senha: nova });
        if (id === perfil.id) toast("Sua senha foi trocada.");
        else { mostrarMensagem(nome, b.dataset.login, nova); toast("Senha trocada! A mensagem pronta está logo acima."); }
      }
      if (acao === "status") {
        const ativo = b.dataset.ativo !== "true";
        const ok = await confirmar({
          titulo: ativo ? `Reativar ${nome}?` : `Pausar o acesso de ${nome}?`,
          texto: ativo ? "A pessoa volta a entrar e continua de onde parou." : "A pessoa não consegue mais entrar até você reativar. O progresso fica guardado.",
          botao: ativo ? "Reativar" : "Pausar acesso", perigo: !ativo,
        });
        if (!ok) return;
        await chamar({ acao: "status", id, ativo });
        toast(ativo ? "Acesso reativado." : "Acesso pausado.");
      }
      if (acao === "excluir") {
        const ok = await confirmar({ titulo: `Excluir ${nome}?`, texto: "A conta e todo o progresso nas aulas serão apagados. Não dá para desfazer.", botao: "Excluir de vez", perigo: true });
        if (!ok) return;
        await chamar({ acao: "excluir", id });
        toast("Conta excluída.");
      }
      carregarStreamers();
    } catch (err) { toast(err.message, true); }
  });

  // ---------- Aulas ----------
  let modulos = [], aulas = [];
  async function carregarAulas() {
    const [m, a] = await Promise.all([
      sb.from("modulos").select("*").order("ordem").order("id"),
      sb.from("aulas").select("*").order("ordem").order("id"),
    ]);
    modulos = m.data || []; aulas = a.data || [];
    renderModulos();
  }

  function renderModulos() {
    const alvo = $("lista-modulos");
    if (!modulos.length) { alvo.innerHTML = '<div class="vazio"><h2>Nenhum módulo ainda</h2><p>Crie o primeiro módulo para começar a adicionar aulas.</p></div>'; return; }
    alvo.innerHTML = modulos.map((m, mi) => {
      const lista = aulas.filter((a) => a.modulo_id === m.id);
      return `
      <div class="card" style="margin-bottom:1.25rem">
        <div class="card__head">
          <div>
            <h2>${esc(m.titulo)} ${m.publicado ? "" : '<span class="chip chip--live">Oculto</span>'} ${m.sequencial === false ? '<span class="chip">Ordem livre</span>' : ""}</h2>
            <span class="muted">${lista.length} aula${lista.length === 1 ? "" : "s"}${m.descricao ? " · " + esc(m.descricao) : ""}</span>
          </div>
          <div class="tabela__acoes">
            <button class="btn btn--outline btn--sm" data-m="editar" data-id="${m.id}">Editar módulo</button>
            ${modulos.length > 1 && !lista.length ? `<button class="btn btn--danger btn--sm" data-m="excluir" data-id="${m.id}">Excluir</button>` : ""}
            <button class="btn btn--primary btn--sm" data-m="nova" data-id="${m.id}">+ Adicionar aula</button>
          </div>
        </div>
        ${lista.length ? lista.map((a, i) => `
          <div class="aula-row">
            <div class="aula-row__ord">
              <button type="button" data-a="subir" data-id="${a.id}" aria-label="Subir" ${i === 0 ? "disabled" : ""}>${ICONES.up}</button>
              <button type="button" data-a="descer" data-id="${a.id}" aria-label="Descer" ${i === lista.length - 1 ? "disabled" : ""}>${ICONES.down}</button>
            </div>
            <div>
              <div class="aula-row__title">Aula ${i + 1} · ${esc(a.titulo)}</div>
              <div class="aula-row__meta">
                ${a.youtube_id ? `<span class="chip chip--ok">YouTube${a.duracao_seg ? " · " + duracaoTexto(a.duracao_seg) : ""}</span>` : a.video_path ? `<span class="chip chip--ok">Vídeo enviado${a.duracao_seg ? " · " + duracaoTexto(a.duracao_seg) : ""}</span>` : '<span class="chip chip--live">Sem vídeo</span>'}
                ${a.permite_avancar ? '<span class="chip">Avançar 10s liberado</span>' : ""}
                ${a.publicado ? "" : '<span class="chip">Oculta</span>'}
              </div>
            </div>
            <div class="tabela__acoes">
              <button class="btn btn--outline btn--sm" data-a="editar" data-id="${a.id}">Editar</button>
              <button class="btn btn--danger btn--sm" data-a="excluir" data-id="${a.id}">Excluir</button>
            </div>
          </div>`).join("") : '<div class="card__body muted">Nenhuma aula neste módulo ainda. Clique em “Adicionar aula”.</div>'}
      </div>`;
    }).join("");
  }

  $("lista-modulos").addEventListener("click", async (e) => {
    const bm = e.target.closest("[data-m]"), ba = e.target.closest("[data-a]");
    try {
      if (bm) {
        const m = modulos.find((x) => x.id === Number(bm.dataset.id));
        if (bm.dataset.m === "nova") abrirAula(null, m);
        if (bm.dataset.m === "editar") abrirModulo(m);
        if (bm.dataset.m === "excluir") {
          if (!(await confirmar({ titulo: `Excluir ${m.titulo}?`, botao: "Excluir", perigo: true }))) return;
          const { error } = await sb.from("modulos").delete().eq("id", m.id);
          if (error) throw error;
          carregarAulas();
        }
      }
      if (ba) {
        const a = aulas.find((x) => x.id === Number(ba.dataset.id));
        const irmas = aulas.filter((x) => x.modulo_id === a.modulo_id);
        if (ba.dataset.a === "editar") abrirAula(a, modulos.find((m) => m.id === a.modulo_id));
        if (ba.dataset.a === "subir" || ba.dataset.a === "descer") {
          const i = irmas.indexOf(a), j = ba.dataset.a === "subir" ? i - 1 : i + 1;
          if (j < 0 || j >= irmas.length) return;
          [irmas[i], irmas[j]] = [irmas[j], irmas[i]];
          await Promise.all(irmas.map((x, k) => sb.from("aulas").update({ ordem: k + 1 }).eq("id", x.id)));
          await carregarAulas();
          carregarStreamers();
        }
        if (ba.dataset.a === "excluir") {
          const ok = await confirmar({ titulo: `Excluir “${a.titulo}”?`, texto: "O vídeo e o progresso dos streamers nesta aula serão apagados. Não dá para desfazer.", botao: "Excluir aula", perigo: true });
          if (!ok) return;
          const { error } = await sb.from("aulas").delete().eq("id", a.id);
          if (error) throw error;
          if (a.video_path) await sb.storage.from("aulas").remove([a.video_path]);
          toast("Aula excluída.");
          await carregarAulas();
          carregarStreamers();
        }
      }
    } catch (err) { toast(err.message || "Algo deu errado.", true); }
  });

  // Módulo
  let moduloEditando = null;
  function abrirModulo(m) {
    moduloEditando = m;
    $("m-dlg-titulo").textContent = m ? "Editar módulo" : "Novo módulo";
    $("m-titulo").value = m ? m.titulo : `Módulo ${modulos.length + 1}`;
    $("m-desc").value = m?.descricao || "";
    $("m-pub").checked = m ? m.publicado : true;
    $("m-seq").checked = m ? m.sequencial !== false : true;
    $("dlg-modulo").showModal();
  }
  $("novo-modulo").addEventListener("click", () => abrirModulo(null));
  $("m-cancelar").addEventListener("click", () => $("dlg-modulo").close());
  $("form-modulo").addEventListener("submit", async (e) => {
    e.preventDefault();
    const dados = { titulo: $("m-titulo").value.trim(), descricao: $("m-desc").value.trim(), publicado: $("m-pub").checked, sequencial: $("m-seq").checked };
    if (!dados.titulo) return;
    const q = moduloEditando
      ? sb.from("modulos").update(dados).eq("id", moduloEditando.id)
      : sb.from("modulos").insert({ ...dados, ordem: (modulos.at(-1)?.ordem || 0) + 1 });
    const { error } = await q;
    if (error) { toast("Não foi possível salvar o módulo.", true); return; }
    $("dlg-modulo").close();
    toast("Módulo salvo.");
    carregarAulas();
    carregarStreamers();
  });

  // Aula
  let aulaEditando = null, moduloDaAula = null, arquivo = null, duracaoArquivo = null, enviando = false;
  function abrirAula(a, m) {
    aulaEditando = a; moduloDaAula = m; arquivo = null; duracaoArquivo = null;
    $("aula-dlg-titulo").textContent = a ? "Editar aula" : `Nova aula · ${m.titulo}`;
    $("a-titulo").value = a?.titulo || "";
    $("a-desc").value = a?.descricao || "";
    $("a-pub").checked = a ? a.publicado : true;
    $("a-yt").value = a?.youtube_id ? "https://youtu.be/" + a.youtube_id : "";
    $("a-avanca").checked = a ? !!a.permite_avancar : false;
    $("a-video").value = "";
    $("a-drop-txt").textContent = a?.video_path ? "Trocar o vídeo (opcional)" : "Escolher vídeo (MP4)";
    $("a-drop-sub").textContent = `Até ${LIMITE_MB} MB. Dica: exporte em 720p para ficar leve.`;
    $("a-upload").hidden = true;
    $("a-erro").hidden = true;
    $("a-salvar").disabled = false;
    $("dlg-aula").showModal();
  }
  $("a-cancelar").addEventListener("click", () => { if (!enviando) $("dlg-aula").close(); });
  $("dlg-aula").addEventListener("cancel", (e) => { if (enviando) e.preventDefault(); });

  function lerDuracao(file) {
    return new Promise((res) => {
      const v = document.createElement("video");
      v.preload = "metadata";
      const url = URL.createObjectURL(file);
      v.onloadedmetadata = () => { URL.revokeObjectURL(url); res(isFinite(v.duration) ? Math.round(v.duration) : null); };
      v.onerror = () => { URL.revokeObjectURL(url); res(null); };
      v.src = url;
    });
  }

  async function escolherArquivo(file) {
    const erro = $("a-erro");
    erro.hidden = true;
    if (!file) return;
    const mb = file.size / 1024 / 1024;
    if (mb > LIMITE_MB) {
      arquivo = null;
      erro.textContent = `Esse vídeo tem ${mb.toFixed(0)} MB e o limite é ${LIMITE_MB} MB. Exporte de novo em 720p (no CapCut, por exemplo) para deixar mais leve.`;
      erro.hidden = false;
      $("a-video").value = "";
      return;
    }
    arquivo = file;
    duracaoArquivo = await lerDuracao(file);
    $("a-drop-txt").textContent = file.name;
    $("a-drop-sub").textContent = `${mb.toFixed(1)} MB${duracaoArquivo ? " · " + duracaoTexto(duracaoArquivo) : ""} · clique para trocar`;
  }
  $("a-video").addEventListener("change", (e) => escolherArquivo(e.target.files[0]));
  const drop = $("a-drop");
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("is-over"); }));
  drop.addEventListener("drop", (e) => escolherArquivo(e.dataTransfer.files[0]));

  function enviarVideo(path, file) {
    return new Promise(async (res, rej) => {
      const { data } = await sb.auth.getSession();
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${SUPABASE_URL}/storage/v1/object/aulas/${path}`);
      xhr.setRequestHeader("Authorization", "Bearer " + data.session.access_token);
      xhr.setRequestHeader("apikey", SUPABASE_KEY);
      xhr.setRequestHeader("x-upsert", "false");
      xhr.setRequestHeader("cache-control", "3600");
      xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        const p = Math.round((e.loaded / e.total) * 100);
        $("a-upbar").style.width = p + "%";
        $("a-uptxt").textContent = `Enviando vídeo… ${p}%`;
      };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? res() : rej(new Error(xhr.status === 413 ? `O vídeo passou de ${LIMITE_MB} MB.` : "Falha ao enviar o vídeo. Tente de novo.")));
      xhr.onerror = () => rej(new Error("A conexão caiu durante o envio. Tente de novo."));
      xhr.send(file);
    });
  }

  $("form-aula").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (enviando) return;
    const erro = $("a-erro");
    erro.hidden = true;
    const titulo = $("a-titulo").value.trim();
    if (!titulo) { erro.textContent = "Dê um título para a aula."; erro.hidden = false; return; }
    const ytTxt = $("a-yt").value.trim();
    const ytId = ytTxt ? ((ytTxt.match(/(?:youtu\.be\/|[?&]v=|embed\/|shorts\/|live\/)([A-Za-z0-9_-]{11})/) || [])[1] || (/^[A-Za-z0-9_-]{11}$/.test(ytTxt) ? ytTxt : null)) : null;
    if (ytTxt && !ytId) { erro.textContent = "Não reconheci esse link do YouTube. Cole o link completo do vídeo (ex.: https://youtu.be/...)."; erro.hidden = false; return; }
    if (ytId && arquivo) { erro.textContent = "Escolha só uma opção: enviar o arquivo OU colar o link do YouTube."; erro.hidden = false; return; }
    enviando = true;
    $("a-salvar").disabled = true;
    $("a-cancelar").disabled = true;
    try {
      const dados = { titulo, descricao: $("a-desc").value.trim(), publicado: $("a-pub").checked, permite_avancar: $("a-avanca").checked };
      let antigo = null;
      if (ytId) {
        dados.youtube_id = ytId;
        if (ytId !== aulaEditando?.youtube_id) dados.duracao_seg = null; // o player registra a duração
        if (aulaEditando?.video_path) { antigo = aulaEditando.video_path; dados.video_path = null; }
      } else if (aulaEditando?.youtube_id && !arquivo) {
        dados.youtube_id = null; // link apagado
        dados.duracao_seg = null;
      }
      if (arquivo) {
        const ext = (arquivo.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
        const path = `modulo-${moduloDaAula.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        $("a-upload").hidden = false;
        $("a-upbar").style.width = "0%";
        await enviarVideo(path, arquivo);
        $("a-uptxt").textContent = "Vídeo enviado! Salvando aula…";
        antigo = aulaEditando?.video_path || null;
        dados.video_path = path;
        dados.youtube_id = null;
        dados.duracao_seg = duracaoArquivo;
      }
      if (aulaEditando) {
        const { error } = await sb.from("aulas").update(dados).eq("id", aulaEditando.id);
        if (error) throw error;
        if (antigo) await sb.storage.from("aulas").remove([antigo]);
      } else {
        const irmas = aulas.filter((x) => x.modulo_id === moduloDaAula.id);
        const { error } = await sb.from("aulas").insert({ ...dados, modulo_id: moduloDaAula.id, ordem: (irmas.at(-1)?.ordem || 0) + 1 });
        if (error) throw error;
      }
      enviando = false;
      $("dlg-aula").close();
      toast("Aula salva!");
      await carregarAulas();
      carregarStreamers();
    } catch (err) {
      erro.textContent = err.message || "Não foi possível salvar a aula.";
      erro.hidden = false;
    } finally {
      enviando = false;
      $("a-salvar").disabled = false;
      $("a-cancelar").disabled = false;
    }
  });

  // ---------- Ranking: planilha do TikTok, criadores, ligas e aviso ----------
  let ligas = [], criadoresAdm = [], perfisStreamers = [], periodoAdm = "30 dias";
  const M0 = mesISO(0), M1 = mesISO(-1), M2 = mesISO(-2);
  const horas = (h) => Number(h || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " h";
  const quandoTxt = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Bahia" }).replace(",", " às");

  async function carregarRanking() {
    const [l, c, p, d, f, pen, cfg] = await Promise.all([
      sb.from("ligas").select("*").order("min_diamantes"),
      sb.from("criadores").select("*").order("usuario"),
      sb.from("profiles").select("id, nome, login").eq("papel", "streamer").order("nome"),
      sb.from("diamantes_mes").select("*").in("mes", [M0, M1, M2]),
      sb.from("desempenho").select("*").order("data", { ascending: false }).order("exportado_em", { ascending: false }).limit(2000),
      sb.from("penalidades").select("*"),
      sb.from("config").select("*"),
    ]);
    ligas = l.data || [];
    renderLigasEdit();
    const conf = Object.fromEntries((cfg.data || []).map((r) => [r.chave, r.valor]));
    if (conf.aviso_ranking != null) $("cfg-aviso").value = conf.aviso_ranking;
    if (conf.ultima_importacao) $("imp-ultima").textContent = "Última planilha: exportada em " + quandoTxt(conf.ultima_importacao) + " (horário da Bahia).";

    perfisStreamers = p.data || [];
    const dm = new Map((d.data || []).map((r) => [r.criador_id + "|" + r.mes, r.quantidade]));
    const pn = new Map((pen.data || []).map((r) => [r.criador_id + "|" + r.mes, r]));
    const ultData = f.data?.[0]?.data;
    const u0 = f.data?.[0];
    periodoAdm = u0?.periodo === "mes" ? `${u0.periodo_inicio.slice(8, 10)}/${u0.periodo_inicio.slice(5, 7)} a ${u0.periodo_fim.slice(8, 10)}/${u0.periodo_fim.slice(5, 7)}` : "30 dias";
    const foto = new Map((f.data || []).filter((x) => x.data === ultData).map((x) => [x.criador_id, x]));
    // status do nível no TikTok no mês passado (último dia importado daquele mês)
    const tt1 = new Map();
    (f.data || []).filter((x) => x.periodo === "mes" && x.periodo_inicio === M1).forEach((x) => { if (!tt1.has(x.criador_id)) tt1.set(x.criador_id, x.status_nivel); });
    criadoresAdm = (c.data || []).map((cr) => ({ ...cr, foto: foto.get(cr.id) || {}, dm0: dm.get(cr.id + "|" + M0) || 0, dm1: dm.get(cr.id + "|" + M1) || 0, dm2: dm.get(cr.id + "|" + M2) || 0, pen0: pn.get(cr.id + "|" + M0), pen1: pn.get(cr.id + "|" + M1), tt1: tt1.get(cr.id) }))
      .sort((a, b) => (b.ativo - a.ativo) || ((b.foto.diamantes || 0) - (a.foto.diamantes || 0)));
    renderCriadores();
  }

  function renderCriadores() {
    const alvo = $("cr-lista");
    if (!criadoresAdm.length) { alvo.innerHTML = '<div class="card__body muted">Importe a planilha do TikTok para ver os criadores aqui.</div>'; $("cr-resumo").textContent = ""; return; }
    const ligados = new Set(criadoresAdm.map((c) => c.user_id).filter(Boolean));
    let pagarAgora = 0, projetado = 0;
    const linhas = criadoresAdm.map((c) => {
      const agora = situacao(ligas, c.dm1, c.dm2, !!c.pen1, c.tt1);
      const proj = situacao(ligas, c.dm0, c.dm1, !!c.pen0);
      if (c.ativo) { pagarAgora += agora.premio; projetado += proj.premio; }
      const conta = perfisStreamers.find((p) => p.id === c.user_id);
      const opcoes = perfisStreamers.filter((p) => p.id === c.user_id || !ligados.has(p.id));
      return `<tr data-c="${esc(c.id)}">
        <td><span class="criador-tt">@${esc(c.usuario)}</span>${c.ativo ? "" : ' <span class="chip chip--live">Saiu da agência</span>'}</td>
        <td><strong>${numero(c.foto.diamantes)}</strong></td>
        <td>${horas(c.foto.horas_live)}</td>
        <td>${numero(c.foto.dias_validos)}</td>
        <td><span class="lanc-liga">${seloLiga(proj.liga, 26)}${esc(proj.liga.nome)}</span></td>
        <td>${moeda(agora.premio)}${c.pen1 ? ' <span class="muted">(cancelada)</span>' : ""}</td>
        <td>
          <select class="select" data-ligar style="min-height:38px;padding:.35rem .6rem;font-size:.9rem;max-width:190px" aria-label="Conta no site de @${esc(c.usuario)}">
            <option value="">— sem conta —</option>
            ${opcoes.map((p) => `<option value="${p.id}" ${p.id === c.user_id ? "selected" : ""}>${esc(p.nome)} (${esc(p.login)})</option>`).join("")}
          </select>
          ${conta ? "" : `<button class="btn btn--outline btn--sm" type="button" data-criar style="margin-top:.35rem">Criar acesso</button>`}
        </td>
        <td><label class="check" title="${c.pen0 ? esc(c.pen0.motivo) : ""}"><input type="checkbox" data-pen ${c.pen0 ? "checked" : ""}> ${c.pen0 ? "Sim" : "Não"}</label></td>
      </tr>`;
    }).join("");
    $("cr-resumo").textContent = `${criadoresAdm.filter((c) => c.ativo).length} criadores · ${ligados.size} com acesso à Área do Streamer`;
    alvo.innerHTML = `
      <div class="card__body" style="display:flex;flex-wrap:wrap;gap:.75rem 2rem;border-bottom:1px solid var(--lilac-100)">
        <div><span class="valor-label">Premiações a pagar em ${nomeMes(M0)}</span><strong style="font-size:1.25rem">${moeda(pagarAgora)}</strong> <span class="muted">(diamantes de ${nomeMes(M1)})</span></div>
        <div><span class="valor-label">Projeção para ${nomeMes(mesISO(1))}</span><strong style="font-size:1.25rem">${moeda(projetado)}</strong> <span class="muted">(se ${nomeMes(M0)} fechasse hoje)</span></div>
      </div>
      <div style="overflow-x:auto">
      <table class="tabela">
        <thead><tr><th>TikTok</th><th>Diamantes (${periodoAdm})</th><th>Horas de LIVE</th><th>Dias válidos</th><th>Liga em ${nomeMes(mesISO(1))}*</th><th>Prêmio de ${nomeMes(M0)}</th><th>Conta no site</th><th>Perdeu prêmio por ${nomeMes(M0)}?</th></tr></thead>
        <tbody>${linhas}</tbody>
      </table></div>
      <div class="card__body muted" style="font-size:.85rem;border-top:1px solid var(--lilac-100)">* Projeção com os diamantes ${periodoAdm === "30 dias" ? "dos últimos 30 dias" : "do mês até agora"}. “Perdeu prêmio” zera a premiação que seria paga no mês seguinte (ex.: banimento de mais de 24h).</div>`;
  }

  $("cr-lista").addEventListener("change", async (e) => {
    const tr = e.target.closest("tr[data-c]");
    if (!tr) return;
    const c = criadoresAdm.find((x) => x.id === tr.dataset.c);
    try {
      if (e.target.matches("[data-ligar]")) {
        const { error } = await sb.from("criadores").update({ user_id: e.target.value || null }).eq("id", c.id);
        if (error) throw error;
        toast(e.target.value ? `@${c.usuario} ligado à conta.` : `@${c.usuario} desligado da conta.`);
      }
      if (e.target.matches("[data-pen]")) {
        if (e.target.checked) {
          const motivo = await confirmar({ titulo: `@${c.usuario} perde a premiação?`, texto: `A premiação que seria paga em ${nomeMes(mesISO(1))} fica zerada. O motivo aparece só para a pessoa.`, botao: "Confirmar", perigo: true, campo: { label: "Motivo", valor: "Banimento de mais de 24h" } });
          if (motivo == null) { e.target.checked = false; return; }
          const { error } = await sb.from("penalidades").upsert({ criador_id: c.id, mes: M0, motivo: motivo.trim() });
          if (error) throw error;
        } else {
          const { error } = await sb.from("penalidades").delete().eq("criador_id", c.id).eq("mes", M0);
          if (error) throw error;
        }
        toast("Premiação atualizada.");
      }
      carregarRanking();
    } catch (err) { toast("Não foi possível salvar. Tente de novo.", true); carregarRanking(); }
  });

  $("cr-lista").addEventListener("click", (e) => {
    const b = e.target.closest("[data-criar]");
    if (!b) return;
    const c = criadoresAdm.find((x) => x.id === b.closest("tr").dataset.c);
    abrirAba("streamers");
    $("n-nome").value = "";
    $("n-login").value = c.usuario;
    $("n-criador").value = c.id;
    $("n-papel").value = "streamer";
    $("n-dica-tt").textContent = `Esta conta será ligada ao TikTok @${c.usuario}.`;
    $("n-dica-tt").hidden = false;
    $("form-novo").scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => $("n-nome").focus(), 300);
  });

  // Importação da planilha (lida aqui no navegador)
  function carregarSheetJS() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
      s.onload = ok; s.onerror = () => falha(new Error("Não foi possível carregar o leitor de planilhas. Verifique a internet."));
      document.head.appendChild(s);
    });
  }
  // Lê as duas planilhas do TikTok LIVE Backstage:
  //  • "Dados do criador" (mês atual, ex.: 01/11 ~ 13/11) — a melhor para as ligas
  //  • "Gerenciar criadores" (últimos 30 dias)
  function lerPlanilha(linhas, nomeArquivo) {
    const txt = (v) => (v == null ? "" : String(v).trim());
    const data = (v) => { const x = txt(v).match(/(\d{4})[:-](\d{2})[:-](\d{2}) (\d{2}:\d{2}:\d{2})/); return x ? `${x[1]}-${x[2]}-${x[3]}T${x[4]}Z` : null; };
    const inteiro = (v) => { const s = txt(v); if (!s || s === "-") return null; const n = parseInt(s.replace(/\D/g, ""), 10); return isNaN(n) ? null : n; };
    const num = (v) => inteiro(v) ?? 0;
    const decimal = (v) => { const s = txt(v); if (!s || s === "-") return 0; const n = parseFloat(s.replace(",", ".")); return isNaN(n) ? 0 : n; };
    const duracao = (v) => {
      const s = txt(v);
      if (!/[hms]/.test(s)) return decimal(s);
      const h = +(s.match(/(\d+)\s*h/) || [0, 0])[1], m = +(s.match(/(\d+)\s*m/) || [0, 0])[1], sg = +(s.match(/(\d+)\s*s/) || [0, 0])[1];
      return Math.round((h + m / 60 + sg / 3600) * 100) / 100;
    };
    const achar = (cab, nome, opcional) => {
      const i = cab.findIndex((h) => h.toLowerCase().startsWith(nome.toLowerCase()));
      if (i < 0 && !opcional) throw new Error(`A planilha não tem a coluna “${nome}”.`);
      return i;
    };
    const pega = (r, i) => (i >= 0 ? r[i] : null);

    const cab0 = (linhas[0] || []).map(txt);
    // ---------- "Dados do criador" (mês) ----------
    if (cab0.some((h) => h.startsWith("Período dos dados"))) {
      const C = {
        per: achar(cab0, "Período dos dados"), id: achar(cab0, "ID do criador"), usuario: achar(cab0, "Nome do criador"),
        entrou: achar(cab0, "Horário de ingresso", true), dia: achar(cab0, "Diamantes"), horas: achar(cab0, "Duração da LIVE"),
        dias: achar(cab0, "Dias válidos de início de LIVE"), seg: achar(cab0, "Novos seguidores", true), tr: achar(cab0, "Transmissões de LIVE", true),
        mp: achar(cab0, "Diamantes do mês passado", true), bat: achar(cab0, "Batalhas", true), fa: achar(cab0, "Total de Diamantes do Fã-clube", true),
        tfas: achar(cab0, "Total de fãs", true), fas: achar(cab0, "Fãs ativos do Fã-clube", true), st: achar(cab0, "Status", true),
        niv: achar(cab0, "Status do nível", true), grad: achar(cab0, "Status da graduação", true),
      };
      // "Status" pode bater em "Status da graduação"; usa a coluna exata
      C.st = cab0.findIndex((h) => h === "Status");
      const out = [];
      let inicio = null, fim = null;
      for (const r of linhas.slice(1)) {
        const id = txt(r[C.id]);
        if (!/^\d+$/.test(id)) continue;
        const p = txt(r[C.per]).match(/(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/);
        if (p) { inicio = p[1]; fim = p[2]; }
        out.push({
          id, usuario: txt(r[C.usuario]), entrou_em: data(pega(r, C.entrou)),
          ativo: txt(pega(r, C.st)).toLowerCase() !== "saiu",
          diamantes: num(r[C.dia]), horas_live: duracao(r[C.horas]), dias_validos: num(r[C.dias]),
          novos_seguidores: inteiro(pega(r, C.seg)), transmissoes: inteiro(pega(r, C.tr)),
          diamantes_mes_passado: inteiro(pega(r, C.mp)), batalhas: inteiro(pega(r, C.bat)),
          diamantes_fa: num(pega(r, C.fa)), total_fas: inteiro(pega(r, C.tfas)), fas_ativos: num(pega(r, C.fas)),
          status_nivel: ["", "-"].includes(txt(pega(r, C.niv))) ? null : txt(pega(r, C.niv)),
          status_graduacao: ["", "-"].includes(txt(pega(r, C.grad))) ? null : txt(pega(r, C.grad)),
        });
      }
      if (!out.length) throw new Error("Não encontrei nenhum criador na planilha.");
      if (!inicio || !fim) throw new Error("Não encontrei o período dos dados na planilha.");
      // A hora da exportação está no nome do arquivo (ex.: Dados_do_criador_2026_11_14_10_13_UTC0.xlsx)
      const f = txt(nomeArquivo).match(/(\d{4})_(\d{2})_(\d{2})_(\d{2})_(\d{2})_UTC0/);
      const exportado = f ? `${f[1]}-${f[2]}-${f[3]}T${f[4]}:${f[5]}:00Z` : new Date().toISOString();
      return { exportado, periodo: "mes", inicio, fim, linhas: out };
    }

    // ---------- "Gerenciar criadores" (últimos 30 dias) ----------
    const m = txt((linhas[0] || [])[0]).match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}:\d{2})/);
    if (!m) throw new Error("Não reconheci a planilha. Use “Dados do criador” ou “Gerenciar criadores” do TikTok LIVE Backstage, sem editar.");
    const exportado = `${m[1]}-${m[2]}-${m[3]}T${m[4]}Z`;
    const cab = (linhas[1] || []).map(txt);
    const C = {
      id: achar(cab, "ID do criador"), usuario: achar(cab, "Nome do criador"), entrou: achar(cab, "Horário de ingresso"), ultima: achar(cab, "Última LIVE"),
      seg: achar(cab, "Seguidores"), dia: achar(cab, "Diamantes nos últimos 30 dias"), dias: achar(cab, "Dias válidos de início de LIVE"),
      horas: achar(cab, "Duração da LIVE"), fa: achar(cab, "Diamantes do Fã-clube"), fas: achar(cab, "Fãs ativos do Fã-clube"),
      nivel: achar(cab, "Nível no mês passado"), exc: achar(cab, "Alcançou o status de Criador excepcional"),
    };
    const out = [];
    for (const r of linhas.slice(2)) {
      const id = txt(r[C.id]);
      if (!/^\d+$/.test(id)) continue;
      out.push({
        id, usuario: txt(r[C.usuario]), entrou_em: data(r[C.entrou]), ultima_live: data(r[C.ultima]),
        seguidores: num(r[C.seg]), diamantes: num(r[C.dia]), dias_validos: num(r[C.dias]), horas_live: duracao(r[C.horas]),
        diamantes_fa: num(r[C.fa]), fas_ativos: num(r[C.fas]), nivel: inteiro(r[C.nivel]),
        excepcional: txt(r[C.exc]).toLowerCase() === "sim",
      });
    }
    if (!out.length) throw new Error("Não encontrei nenhum criador na planilha.");
    return { exportado, periodo: "30d", inicio: null, fim: null, linhas: out };
  }
  async function importar(file) {
    const erro = $("imp-erro"), ok = $("imp-ok");
    erro.hidden = true; ok.hidden = true;
    if (!file) return;
    $("imp-drop").querySelector("strong").textContent = "Lendo a planilha…";
    try {
      await carregarSheetJS();
      // tudo como texto, para o ID do criador (número grande) não perder dígitos
      const wb = window.XLSX.read(await file.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const linhas = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: null });
      const p = lerPlanilha(linhas, file.name);
      const { data, error } = await sb.rpc("importar_dados", { p_linhas: p.linhas, p_exportado: p.exportado, p_periodo: p.periodo, p_inicio: p.inicio, p_fim: p.fim });
      if (error) throw new Error(error.message.includes("PATOX") ? error.message : "Não foi possível salvar os dados. Tente de novo.");
      const dm = (s) => s.slice(8, 10) + "/" + s.slice(5, 7);
      ok.innerHTML = `Pronto! <strong>${data.criadores} criadores</strong> atualizados ` +
        (p.periodo === "mes" ? `com os dados de ${dm(p.inicio)} a ${dm(p.fim)}.` : `com a planilha dos últimos 30 dias exportada em ${quandoTxt(p.exportado)}.`) +
        (data.mais_nova ? "" : " <br>Obs.: essa planilha é mais antiga que a última importada, então só entrou no histórico.") +
        (data.ligados ? ` <br>${data.ligados} conta(s) ligada(s) automaticamente pelo @.` : "");
      ok.hidden = false;
      carregarRanking();
    } catch (err) {
      erro.textContent = err.message || "Não foi possível ler a planilha.";
      erro.hidden = false;
    } finally {
      $("imp-drop").querySelector("strong").textContent = "Escolher a planilha do TikTok (.xlsx)";
      $("imp-arquivo").value = "";
    }
  }
  $("imp-arquivo").addEventListener("change", (e) => importar(e.target.files[0]));
  const dropImp = $("imp-drop");
  ["dragenter", "dragover"].forEach((t) => dropImp.addEventListener(t, (e) => { e.preventDefault(); dropImp.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach((t) => dropImp.addEventListener(t, (e) => { e.preventDefault(); dropImp.classList.remove("is-over"); }));
  dropImp.addEventListener("drop", (e) => importar(e.dataTransfer.files[0]));

  function renderLigasEdit() {
    $("l-tabela").innerHTML = `
      <thead><tr><th></th><th>Nome da liga</th><th>A partir de (diamantes)</th><th>Avançou (R$)</th><th>Manteve (R$)</th><th>Cor</th></tr></thead>
      <tbody>${ligas.map((l, i) => `<tr data-l="${i}">
        <td>${seloLiga(l, 36)}</td>
        <td><input class="input" data-f="nome" value="${esc(l.nome)}" aria-label="Nome da liga ${i + 1}"></td>
        <td><input class="input" data-f="min_diamantes" inputmode="numeric" value="${numero(l.min_diamantes)}" ${i === 0 ? "readonly title='A primeira liga sempre começa no zero'" : ""} aria-label="Mínimo de diamantes"></td>
        <td><input class="input" data-f="valor_avancou" inputmode="decimal" value="${Number(l.valor_avancou).toFixed(2).replace(".", ",")}" aria-label="Valor avançou"></td>
        <td><input class="input" data-f="valor_manteve" inputmode="decimal" value="${Number(l.valor_manteve).toFixed(2).replace(".", ",")}" aria-label="Valor manteve"></td>
        <td><input type="color" data-f="cor" value="${esc(l.cor)}" aria-label="Cor do selo" style="width:44px;height:40px;border:0;background:none;cursor:pointer"></td>
      </tr>`).join("")}</tbody>`;
  }
  $("l-tabela").addEventListener("input", (e) => {
    const tr = e.target.closest("tr[data-l]");
    if (!tr) return;
    const l = ligas[Number(tr.dataset.l)];
    if (e.target.dataset.f === "cor") { l.cor = e.target.value; tr.querySelector("td").innerHTML = seloLiga(l, 36); }
  });
  $("l-salvar").addEventListener("click", async () => {
    const reais = (v) => Number(String(v).replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".")) || 0;
    const novas = [...$("l-tabela").querySelectorAll("tr[data-l]")].map((tr, i) => {
      const g = (f) => tr.querySelector(`[data-f="${f}"]`).value;
      const soDigitos = (v) => Number(String(v || "").replace(/\D/g, "")) || 0;
      return { id: ligas[i].id, nome: g("nome").trim(), min_diamantes: i === 0 ? 0 : soDigitos(g("min_diamantes")), valor_avancou: reais(g("valor_avancou")), valor_manteve: reais(g("valor_manteve")), cor: g("cor") };
    });
    for (let i = 0; i < novas.length; i++) {
      if (!novas[i].nome) { toast(`Dê um nome para a liga ${i + 1}.`, true); return; }
      if (i > 0 && novas[i].min_diamantes <= novas[i - 1].min_diamantes) { toast(`A faixa de “${novas[i].nome}” precisa começar acima de “${novas[i - 1].nome}”.`, true); return; }
    }
    const btn = $("l-salvar");
    btn.disabled = true;
    const res = await Promise.all(novas.map(({ id, ...d }, i) => sb.from("ligas").update({ ...d, ordem: i + 1 }).eq("id", id)));
    btn.disabled = false;
    if (res.some((r) => r.error)) { toast("Não foi possível salvar as ligas.", true); return; }
    toast("Ligas salvas!");
    carregarRanking();
  });

  $("cfg-salvar").addEventListener("click", async () => {
    const { error } = await sb.from("config").upsert({ chave: "aviso_ranking", valor: $("cfg-aviso").value.trim() });
    toast(error ? "Não foi possível salvar o aviso." : "Aviso salvo!", !!error);
  });


  // ---------- Pagamentos: meses concluídos / em andamento ----------
  const NIVEL_CHIP = { "Subiu de nível": "chip--ok", "Mantido": "", "Não foi mantido": "chip--live" };
  const SIT_TXT = { avancou: "↑ Avançou", manteve: "= Manteve", caiu: "↓ Caiu" };
  const Mes = (iso, ano) => { const n = nomeMes(iso, ano); return n[0].toUpperCase() + n.slice(1); };
  const paraReais = (v) => { const t = String(v ?? "").replace(/[^\d,.]/g, ""); if (!t) return NaN; return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); };
  let mesesPag = [], mesPag = null, linhasPag = [];
  const cachePag = new Map();

  async function dadosMes(X) {
    if (cachePag.has(X)) return cachePag.get(X);
    const Xa = mesISO(-1, X);
    const info = mesesPag.find((m) => m.mes === X);
    const [l, c, f, d, pn, pg] = await Promise.all([
      sb.from("ligas").select("*").order("min_diamantes"),
      sb.from("criadores").select("id, usuario, ativo, user_id"),
      sb.from("desempenho").select("*").eq("periodo", "mes").eq("periodo_inicio", X).eq("data", info.ultima_data),
      sb.from("diamantes_mes").select("criador_id, mes, quantidade").in("mes", [X, Xa]),
      sb.from("penalidades").select("*").eq("mes", X),
      sb.from("pagamentos").select("*").eq("mes", X),
    ]);
    if (f.error || l.error) throw new Error("Não foi possível carregar os pagamentos.");
    const cr = new Map((c.data || []).map((x) => [x.id, x]));
    const q = new Map((d.data || []).map((r) => [r.criador_id + "|" + r.mes, r.quantidade]));
    const pen = new Map((pn.data || []).map((r) => [r.criador_id, r]));
    const regs = new Map((pg.data || []).map((r) => [r.criador_id, r]));
    const linhas = (f.data || []).map((foto) => {
      const id = foto.criador_id;
      const dia = q.get(id + "|" + X) ?? foto.diamantes;
      const ant = q.get(id + "|" + Xa) || 0;
      const s = situacao(l.data, dia, ant, pen.has(id), foto.status_nivel);
      const bruto = situacao(l.data, dia, ant, false, foto.status_nivel).premio;
      const reg = regs.get(id) || null;
      const valor = reg ? Number(reg.valor) : s.premio;
      return { id, foto, cr: cr.get(id) || { usuario: "?" }, dia, s, calc: s.premio, bruto, pen: pen.get(id), reg, valor, pago: !!reg?.pago, ajustado: !!reg && Number(reg.valor) !== s.premio };
    }).sort((a, b) => b.valor - a.valor || b.dia - a.dia);
    const r = { linhas, info, total: linhas.reduce((t, x) => t + x.valor, 0), pago: linhas.filter((x) => x.pago).reduce((t, x) => t + x.valor, 0) };
    cachePag.set(X, r);
    return r;
  }

  async function carregarFechamento() {
    cachePag.clear();
    const { data: ms } = await sb.rpc("meses_ranking");
    mesesPag = ms || [];
    if (!mesesPag.length) { $("p-meses").innerHTML = '<div class="muted">Importe a planilha “Dados do criador” para ver os pagamentos.</div>'; $("p-mes").innerHTML = ""; return; }
    if (!mesesPag.some((m) => m.mes === mesPag)) mesPag = (mesesPag.find((m) => m.mes < M0) || mesesPag[0]).mes;
    await renderMesesPag();
    await renderMesPag();
  }

  async function renderMesesPag() {
    const cards = await Promise.all(mesesPag.map(async (m) => {
      const fechado = m.mes < M0;
      let d = null; try { d = await dadosMes(m.mes); } catch (_) {}
      const falta = d ? d.total - d.pago : 0;
      return `<button type="button" class="mes-card ${fechado ? "" : "mes-card--andamento"}" data-pmes="${m.mes}" aria-pressed="${m.mes === mesPag}">
        <span class="mes-card__topo"><strong>${Mes(m.mes, true)}</strong><span class="chip ${fechado ? (falta > 0 ? "chip--live" : "chip--ok") : ""}">${fechado ? (falta > 0 ? "Concluído · falta pagar" : "Concluído · tudo pago") : "Em andamento"}</span></span>
        <span class="mes-card__linha">${fechado ? `Pagar em ${nomeMes(mesISO(1, m.mes))}` : `Dados até ${m.ultima_data.slice(8, 10)}/${m.ultima_data.slice(5, 7)} · prévia`}</span>
        ${d ? `<span class="mes-card__valores"><span>Total <b>${moeda(d.total)}</b></span><span>Pago <b style="color:#17804A">${moeda(d.pago)}</b></span><span>Falta <b>${moeda(falta)}</b></span></span>` : ""}
      </button>`;
    }));
    $("p-meses").innerHTML = cards.join("");
  }
  $("p-meses").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-pmes]");
    if (!b) return;
    mesPag = b.dataset.pmes;
    $("p-meses").querySelectorAll("[data-pmes]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.pmes === mesPag)));
    await renderMesPag();
  });

  async function renderMesPag() {
    const X = mesPag, Xp = mesISO(1, X), fechado = X < M0;
    let d;
    try { d = await dadosMes(X); } catch (err) { $("p-mes").innerHTML = `<div class="alert alert--erro">${esc(err.message)}</div>`; return; }
    linhasPag = d.linhas;
    const falta = d.linhas.filter((r) => r.valor > 0 && !r.pago);
    const pagos = d.linhas.filter((r) => r.pago);
    const cont = (fn) => d.linhas.filter(fn).length;
    const linhaLista = (r, tipo) => `
      <div class="pag-item" data-pid="${esc(r.id)}">
        ${seloLiga(r.s.liga, 34)}
        <div style="min-width:0">
          <div class="criador-tt">@${esc(r.cr.usuario)}${r.cr.ativo === false ? ' <span class="chip chip--live">Saiu</span>' : ""}</div>
          <div class="muted" style="font-size:.82rem">${esc(r.s.liga.nome)} · ${SIT_TXT[r.s.tipo]} · ${numero(r.dia)} diamantes${r.ajustado ? ` · <span title="Valor da tabela: ${moeda(r.calc)}">valor ajustado</span>` : ""}${r.s.semTT ? ' · <span title="Pela regra, quem não mantém o nível no TikTok não recebe. Valor ajustado manualmente.">⚠️ não manteve no TikTok</span>' : ""}</div>
          ${tipo === "pago" ? `<div class="muted" style="font-size:.8rem">Pago em ${new Date(r.reg.pago_em).toLocaleDateString("pt-BR", { timeZone: "America/Bahia" })}${r.reg.obs ? " · " + esc(r.reg.obs) : ""}</div>` : r.reg?.obs ? `<div class="muted" style="font-size:.8rem">${esc(r.reg.obs)}</div>` : ""}
        </div>
        <strong class="pag-item__valor">${moeda(r.valor)}</strong>
        <div class="tabela__acoes">
          ${tipo === "pago"
            ? `<button class="btn btn--outline btn--sm" type="button" data-pacao="desfazer">Desfazer</button>`
            : `<button class="btn btn--primary btn--sm" type="button" data-pacao="pagar" ${fechado ? "" : 'disabled title="O mês ainda está em andamento"'}>Marcar como pago</button>`}
          <button class="btn btn--ghost btn--sm" type="button" data-pacao="editar">Editar</button>
        </div>
      </div>`;
    $("p-mes").innerHTML = `
      <div class="card">
        <div class="card__head">
          <div>
            <h2>${Mes(X, true)} <span class="chip ${fechado ? "chip--ok" : ""}">${fechado ? "Concluído" : "Em andamento"}</span></h2>
            <span class="muted">Diamantes de ${nomeMes(X)} · premiação paga em ${nomeMes(Xp)}</span>
          </div>
          <button class="btn btn--primary btn--sm" type="button" id="p-copiar">Copiar lista de pagamento</button>
        </div>
        ${fechado ? "" : `<div class="card__body" style="padding-bottom:0"><div class="alert alert--info">Mês em andamento (dados até ${d.info.ultima_data.slice(8, 10)}/${d.info.ultima_data.slice(5, 7)}). Os valores são uma prévia e mudam a cada planilha. O botão “Marcar como pago” libera quando o mês terminar.</div></div>`}
        <div class="numeros" style="padding:1.25rem">
          <div class="numero-card"><span class="valor-label">Total do mês</span><strong>${moeda(d.total)}</strong><small>${cont((r) => r.valor > 0)} streamer(s) com premiação</small></div>
          <div class="numero-card"><span class="valor-label">Já pago</span><strong style="color:#17804A">${moeda(d.pago)}</strong><small>${pagos.length} pagamento(s)</small></div>
          <div class="numero-card"><span class="valor-label">Falta pagar</span><strong style="color:${d.total - d.pago > 0 ? "var(--error)" : "inherit"}">${moeda(d.total - d.pago)}</strong><small>${falta.length} streamer(s)</small></div>
          <div class="numero-card"><span class="valor-label">Nível no TikTok</span><strong>${cont((r) => r.foto.status_nivel === "Subiu de nível")} subiram</strong><small>${cont((r) => r.foto.status_nivel === "Mantido")} mantiveram · ${cont((r) => r.foto.status_nivel === "Não foi mantido")} não mantiveram</small></div>
        </div>
      </div>

      <div class="duas-col">
        <div class="card">
          <div class="card__head"><h2>Falta pagar <span class="chip chip--live">${falta.length}</span></h2><strong>${moeda(d.total - d.pago)}</strong></div>
          <div data-plista>${falta.length ? falta.map((r) => linhaLista(r, "falta")).join("") : `<div class="card__body muted">${pagos.length ? "Tudo pago neste mês. 🎉" : "Ninguém com premiação neste mês."}</div>`}</div>
        </div>
        <div class="card">
          <div class="card__head"><h2>Já pago <span class="chip chip--ok">${pagos.length}</span></h2><strong style="color:#17804A">${moeda(d.pago)}</strong></div>
          <div data-plista>${pagos.length ? pagos.map((r) => linhaLista(r, "pago")).join("") : '<div class="card__body muted">Nenhum pagamento marcado ainda.</div>'}</div>
        </div>
      </div>

      <details class="card">
        <summary class="card__head" style="cursor:pointer"><h2>Resultado de todos os streamers (${d.linhas.length})</h2><span class="muted">Diamantes, nível no TikTok, liga e ajustes</span></summary>
        <div style="overflow-x:auto">
        <table class="tabela" id="p-tabela">
          <thead><tr><th>TikTok</th><th>Diamantes</th><th>Horas / dias</th><th>Nível no TikTok</th><th>Liga em ${nomeMes(Xp)}</th><th>Situação</th><th>Valor</th><th>Perdeu prêmio?</th><th></th></tr></thead>
          <tbody>${d.linhas.map((r) => `<tr data-pid="${esc(r.id)}">
            <td><span class="criador-tt">@${esc(r.cr.usuario)}</span>${r.cr.ativo === false ? ' <span class="chip chip--live">Saiu</span>' : ""}</td>
            <td><strong>${numero(r.dia)}</strong></td>
            <td>${horas(r.foto.horas_live)} · ${numero(r.foto.dias_validos)} d</td>
            <td>${r.foto.status_nivel ? `<span class="chip ${NIVEL_CHIP[r.foto.status_nivel] ?? ""}">${esc(r.foto.status_nivel)}</span>` : '<span class="muted">—</span>'}</td>
            <td><span class="lanc-liga">${seloLiga(r.s.liga, 26)}${esc(r.s.liga.nome)}</span></td>
            <td>${SIT_TXT[r.s.tipo]}</td>
            <td><strong>${moeda(r.valor)}</strong>${r.pago ? ' <span class="chip chip--ok">Pago</span>' : ""}${r.ajustado ? ' <span class="muted" title="Valor da tabela: ' + moeda(r.calc) + '">(ajustado)</span>' : ""}${r.pen ? ' <span class="muted">(prêmio cancelado)</span>' : ""}${r.s.semTT ? ` <span class="muted" title="Pela liga seria ${moeda(r.s.base)}">(não manteve o nível no TikTok)</span>` : ""}</td>
            <td><label class="check" title="${r.pen ? esc(r.pen.motivo) : ""}"><input type="checkbox" data-ppen ${r.pen ? "checked" : ""} ${r.bruto > 0 || r.pen ? "" : "disabled"}> ${r.pen ? "Sim" : "Não"}</label></td>
            <td><button class="btn btn--ghost btn--sm" type="button" data-pacao="editar">Editar</button></td>
          </tr>`).join("")}</tbody>
        </table></div>
      </details>`;
  }

  async function aplicarPagamento(fn) {
    try { await fn(); }
    catch (err) { toast("Não foi possível salvar. Tente de novo.", true); }
    cachePag.delete(mesPag);
    await renderMesesPag();
    await renderMesPag();
  }

  $("p-mes").addEventListener("click", async (e) => {
    if (e.target.closest("#p-copiar")) return copiarListaPag();
    const b = e.target.closest("[data-pacao]");
    if (!b || b.disabled) return;
    const r = linhasPag.find((x) => x.id === b.closest("[data-pid]").dataset.pid);
    if (!r) return;
    const X = mesPag, chave = { criador_id: r.id, mes: X };
    const acao = b.dataset.pacao;
    if (acao === "pagar") {
      await aplicarPagamento(async () => {
        const { error } = await sb.from("pagamentos").upsert({ ...chave, valor: r.valor, pago: true, pago_em: new Date().toISOString(), obs: r.reg?.obs || "", atualizado_em: new Date().toISOString() });
        if (error) throw error;
        toast(`@${r.cr.usuario}: ${moeda(r.valor)} marcado como pago.`);
      });
    }
    if (acao === "desfazer") {
      await aplicarPagamento(async () => {
        const q = r.valor === r.calc && !r.reg?.obs
          ? sb.from("pagamentos").delete().eq("criador_id", r.id).eq("mes", X)
          : sb.from("pagamentos").update({ pago: false, pago_em: null, atualizado_em: new Date().toISOString() }).eq("criador_id", r.id).eq("mes", X);
        const { error } = await q;
        if (error) throw error;
        toast("Pagamento desmarcado. Voltou para “Falta pagar”.");
      });
    }
    if (acao === "editar") {
      const novo = await confirmar({
        titulo: `Valor para @${r.cr.usuario}`,
        texto: `Pela tabela da PATOX: ${moeda(r.calc)}${r.pen ? " (prêmio cancelado)" : r.s.semTT ? " (não manteve o nível no TikTok)" : ""}. Digite outro valor para ajustar (ex.: bônus ou desconto), ou deixe ${moeda(r.calc)} para voltar ao valor da tabela.${r.pago ? " Este pagamento já está marcado como pago." : ""}`,
        botao: "Salvar valor",
        campo: { label: "Valor (R$)", valor: r.valor.toFixed(2).replace(".", ",") },
      });
      if (novo == null) return;
      const v = Math.round(paraReais(novo) * 100) / 100;
      if (!isFinite(v) || v < 0) { toast("Valor inválido. Use, por exemplo, 150,00.", true); return; }
      await aplicarPagamento(async () => {
        let q;
        if (r.pago) q = sb.from("pagamentos").update({ valor: v, atualizado_em: new Date().toISOString() }).eq("criador_id", r.id).eq("mes", X);
        else if (v === r.calc) q = sb.from("pagamentos").delete().eq("criador_id", r.id).eq("mes", X);
        else q = sb.from("pagamentos").upsert({ ...chave, valor: v, pago: false, pago_em: null, atualizado_em: new Date().toISOString() });
        const { error } = await q;
        if (error) throw error;
        toast(v === r.calc && !r.pago ? "Voltou para o valor da tabela." : `Valor de @${r.cr.usuario} ajustado para ${moeda(v)}.`);
      });
    }
  });

  $("p-mes").addEventListener("change", async (e) => {
    if (!e.target.matches("[data-ppen]")) return;
    const r = linhasPag.find((x) => x.id === e.target.closest("[data-pid]").dataset.pid);
    const X = mesPag;
    if (e.target.checked) {
      const motivo = await confirmar({ titulo: `@${r.cr.usuario} perde a premiação de ${nomeMes(X)}?`, texto: "O valor fica zerado. O motivo aparece só para a pessoa.", botao: "Confirmar", perigo: true, campo: { label: "Motivo", valor: "Banimento de mais de 24h" } });
      if (motivo == null) { e.target.checked = false; return; }
      await aplicarPagamento(async () => {
        const { error } = await sb.from("penalidades").upsert({ criador_id: r.id, mes: X, motivo: motivo.trim() });
        if (error) throw error;
        toast("Premiação cancelada.");
      });
    } else {
      await aplicarPagamento(async () => {
        const { error } = await sb.from("penalidades").delete().eq("criador_id", r.id).eq("mes", X);
        if (error) throw error;
        toast("Premiação restaurada.");
      });
    }
  });

  async function copiarListaPag() {
    const X = mesPag;
    const d = await dadosMes(X);
    const lista = d.linhas.filter((r) => r.valor > 0);
    const linha = (r) => `@${r.cr.usuario} · ${r.s.liga.nome} (${r.s.tipo === "avancou" ? "avançou" : r.s.tipo === "manteve" ? "manteve" : "caiu"}) · ${moeda(r.valor)}`;
    const falta = lista.filter((r) => !r.pago), pagos = lista.filter((r) => r.pago);
    const txt = `Premiações PATOX LIVE · diamantes de ${nomeMes(X, true)} (pagamento até o dia 10 de ${nomeMes(mesISO(1, X))})\n` +
      (lista.length ? (falta.length ? `\n⏳ Falta pagar:\n${falta.map(linha).join("\n")}\n` : "") + (pagos.length ? `\n✅ Já pago:\n${pagos.map(linha).join("\n")}\n` : "") : "\nNinguém com premiação neste mês.\n") +
      `\nTotal: ${moeda(d.total)} · Pago: ${moeda(d.pago)} · Falta: ${moeda(d.total - d.pago)}`;
    try { await navigator.clipboard.writeText(txt); toast("Lista copiada! É só colar."); }
    catch (_) { await confirmar({ titulo: "Lista de pagamento", texto: "Copie o texto abaixo:", botao: "Fechar", campo: { label: "Lista", valor: txt } }); }
  }

  // ---------- Roleta ----------
  const dataHora = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Bahia" }).replace(",", " às");
  // nunca deixa a aba presa em "Carregando…": se algo der errado, mostra o aviso
  async function carregarRoleta() {
    try { await _carregarRoleta(); }
    catch (e) {
      console.error(e);
      $("r-painel").innerHTML = `<div class="alert alert--erro">Não consegui montar a Roleta agora. Toque em <strong>Recarregar</strong> ou abra o Painel de novo. (${esc(e && e.message ? e.message : String(e))})</div><button class="btn btn--ghost" type="button" onclick="location.reload()">Recarregar</button>`;
    }
  }
  async function _carregarRoleta() {
    const alvo = $("r-painel");
    const mes = mesISO();
    // ordem igual à da lista abaixo: painel, dias especiais (rb) e pedidos da loja (rq)
    const [rp, rb, rq] = await Promise.all([
      sb.rpc("roleta_painel", { p_mes: mes }),
      sb.from("roleta_bonus").select("dia, nome").gte("dia", mes).lt("dia", mesISO(1)).order("dia"),
      sb.from("loja_pedidos").select("id, criador_id, origem, descricao, moedas, custo, entregue, entregue_em, criado_em, obs").eq("mes", mes).eq("teste", false).order("criado_em", { ascending: false }),
    ]);
    if (rp.error) { alvo.innerHTML = `<div class="alert alert--erro">${esc(rp.error.message)}</div>`; return; }
    const p = rp.data, cfg = p.config;
    if (!cfg) { alvo.innerHTML = `<div class="card"><div class="card__body muted">A roleta não está aberta em ${nomeMes(mes)}.</div></div>`; return; }
    const quem = Object.fromEntries((p.streamers || []).map((s) => [s.criador, s.usuario]));
    const bonus = (rb && rb.data) || [];
    const peds = rq.data || [];
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const aberta = cfg.inicio <= hoje;
    const dm = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "—");
    const limite = cfg.limite_raros_total != null ? ` de ${cfg.limite_raros_total}` : "";
    const pend = peds.filter((x) => !x.entregue), feitos = peds.filter((x) => x.entregue);
    const item = (x) => `
      <div class="pag-item" style="grid-template-columns:minmax(0,1fr) auto" data-rped="${x.id}">
        <div style="min-width:0">
          <div class="criador-tt">@${esc(quem[x.criador_id] || x.criador_id)}</div>
          <div><strong>${esc(x.descricao)}</strong></div>
          <div class="muted" style="font-size:.82rem">${x.origem === "roleta" ? "Prêmio raro da roleta" : "Loja · " + numero(x.moedas) + " moedas"} · ${dataHora(x.criado_em)}${x.entregue && x.entregue_em ? " · entregue em " + dataHora(x.entregue_em) : ""}</div>
          ${x.obs ? (/^https:\/\/[^\s"'<>]+$/.test(x.obs.trim()) ? `<div style="margin-top:6px"><a class="btn btn--live btn--sm" href="${esc(x.obs.trim())}" target="_blank" rel="noopener noreferrer">🛒 Abrir link para comprar</a></div>` : `<div class="muted" style="font-size:.82rem;margin-top:4px">${esc(x.obs)}</div>`) : ""}
        </div>
        <strong class="pag-item__valor">${Number(x.custo) > 0 ? moeda(x.custo) : "grátis"}</strong>
        <div class="tabela__acoes" style="grid-column:1/-1">${x.entregue
          ? '<button class="btn btn--ghost btn--sm" type="button" data-racao="desfazer">Desfazer</button>'
          : '<button class="btn btn--primary btn--sm" type="button" data-racao="entregar">Marcar como entregue</button>'}</div>
      </div>`;
    const lista = [...(p.streamers || [])].sort((a, b) => {
      const sa = situacaoRoleta(a), sb2 = situacaoRoleta(b);
      if (sa.ordem !== sb2.ordem) return sa.ordem - sb2.ordem;
      if (sa.ordem <= 1) return new Date(b.ultimo_giro) - new Date(a.ultimo_giro);
      return Number(b.tickets) - Number(a.tickets) || a.usuario.localeCompare(b.usuario);
    });
    const jaGiraram = lista.filter((s) => Number(s.giros) > 0).length;
    const naoGiraram = lista.filter((s) => Number(s.giros) === 0);
    const parados = lista.filter((s) => situacaoRoleta(s).ordem > 0 && Number(s.tickets) > 0).length;
    const ultimos = p.ultimos_giros || [], semLogin = p.sem_login_lista || [];
    naoGiraramRoleta = naoGiraram.map((s) => "@" + s.usuario);
    alvo.innerHTML = `
      <div class="card">
        <div class="card__head">
          <div>
            <h2>${cfg.tema === "natal" ? "Roleta de Natal" : cfg.tema === "ano_novo" ? "Roleta de Ano Novo " + (Number(mes.slice(0, 4)) + 1) : "Roleta de " + nomeMes(mes)} <span class="chip ${cfg.bloqueada ? "chip--live" : aberta ? "chip--ok" : ""}">${cfg.bloqueada ? "Bloqueada para os streamers" : aberta ? "Aberta" : "Abre em " + dm(cfg.inicio)}</span></h2>
            <span class="muted">Horas contam a partir de ${dm(cfg.inicio)} · 1 ticket a cada ${Number(cfg.horas_por_ticket) === 1 ? "hora" : cfg.horas_por_ticket + " h"} de live${cfg.max_tickets_dia ? " (até " + cfg.max_tickets_dia + " por dia)" : ""} · até ${moeda(cfg.limite_pagos_streamer)} em itens pagos por streamer${bonus.length ? " · " + bonus.map((b) => "dia " + dm(b.dia) + ": " + esc(b.nome)).join(", ") : ""}</span>
          </div>
          <div class="tabela__acoes">
            <a class="btn btn--ghost btn--sm" href="roleta.html">Abrir a roleta (modo teste)</a>
            <button class="btn btn--sm ${cfg.bloqueada ? "btn--primary" : "btn--danger"}" type="button" id="r-bloqueio" data-bloq="${cfg.bloqueada ? "0" : "1"}">${cfg.bloqueada ? "Liberar para os streamers" : "Bloquear a roleta"}</button>
          </div>
        </div>
        ${cfg.bloqueada ? `<div class="card__body" style="padding-bottom:0"><div class="alert alert--erro">A roleta está bloqueada: os streamers não veem a aba Roleta e não conseguem girar nem trocar. Você continua podendo testar. Quando quiser abrir, aperte “Liberar para os streamers”.</div></div>` : ""}
        ${p.sem_login > 0 ? `<div class="card__body" style="padding-bottom:0"><div class="alert alert--info">${p.sem_login} streamer(s) ativo(s) ainda não têm login na Área do Streamer, então não conseguem usar a roleta. Crie o acesso na aba Streamers.</div></div>` : ""}
        <div class="numeros" style="padding:1.25rem">
          <div class="numero-card"><span class="valor-label">Giros no mês</span><strong>${numero(p.giros)}</strong><small>${lista.length} streamer(s) com login</small></div>
          <div class="numero-card"><span class="valor-label">Prêmios raros</span><strong>${numero(p.raros)}${limite}</strong><small>${cfg.limite_raros_total != null ? "limite do mês para todos" : "no máximo " + cfg.limite_por_premio + " de cada"}</small></div>
          <div class="numero-card"><span class="valor-label">Gasto da PATOX</span><strong>${moeda(p.gasto)}</strong><small>prêmios raros + Pix + equipamentos</small></div>
          <div class="numero-card"><span class="valor-label">Para entregar</span><strong style="color:${p.pendentes > 0 ? "var(--error)" : "inherit"}">${numero(p.pendentes)}</strong><small>pedido(s) pendente(s)</small></div>
        </div>
      </div>

      <div class="card">
        <div class="card__head">
          <div>
            <h2>Quem está girando</h2>
            <span class="muted">${numero(jaGiraram)} de ${numero(lista.length)} streamers com login já giraram em ${nomeMes(mes)}${parados ? ` · ${numero(parados)} com tickets parados` : ""}${p.sem_login ? ` · ${numero(p.sem_login)} sem login` : ""}</span>
          </div>
          ${naoGiraram.length ? `<button class="btn btn--ghost btn--sm" type="button" id="r-copiar-nao">Copiar @ de quem não girou</button>` : ""}
        </div>
        <div style="overflow-x:auto">
        <table class="tabela">
          <thead><tr><th>TikTok</th><th>Situação</th><th>Último giro</th><th>Giros feitos</th><th>Tickets para girar</th><th>Moedas</th><th>Horas de live desde ${dm(cfg.inicio)}</th><th>Meta do Backstage</th><th></th></tr></thead>
          <tbody>${lista.map((s) => { const st = situacaoRoleta(s); return `<tr>
            <td><span class="criador-tt">@${esc(s.usuario)}</span>${s.penalidade ? ` <span class="chip chip--live" title="${esc(s.penalidade.motivo)}">Zerado ${dataHora(s.penalidade.em).slice(0, 5)}</span>` : ""}</td>
            <td data-label="Situação"><span class="chip ${st.cls}">${st.txt}</span></td>
            <td data-label="Último giro">${s.ultimo_giro ? `${dataHora(s.ultimo_giro)} <small class="muted">(${quandoFoi(s.ultimo_giro)})</small>` : '<span class="muted">nunca</span>'}</td>
            <td data-label="Giros feitos">${numero(s.giros)}</td>
            <td data-label="Tickets para girar"><strong style="color:${Number(s.tickets) > 0 && !(st.ordem === 0) ? "var(--error)" : "inherit"}">${numero(s.tickets)}</strong></td>
            <td data-label="Moedas">${numero(s.moedas)}</td>
            <td data-label="Horas de live desde ${dm(cfg.inicio)}">${horas(s.horas)}</td>
            <td data-label="Meta do Backstage">${s.meta_ok ? '<span class="chip chip--ok">Bateu</span>' : '<span class="muted">Ainda não</span>'}</td>
            <td><div class="tabela__acoes"><a class="btn btn--ghost btn--sm" href="roleta.html?ver=${encodeURIComponent(s.criador)}">Ver como</a><button class="btn btn--danger btn--sm" type="button" data-rzerar="${esc(s.criador)}" data-ruser="${esc(s.usuario)}" title="Live AFK: zera os tickets e as moedas">Zerar (AFK)</button></div></td>
          </tr>`; }).join("")}</tbody>
        </table></div>
        <div class="card__body muted" style="font-size:.85rem;display:grid;gap:4px">
          <div><strong>Giros feitos:</strong> quantas vezes o streamer já girou a roleta neste mês.</div>
          <div><strong>Tickets para girar:</strong> giros que ele ainda pode fazer. Em vermelho quando ele tem tickets e não está girando: vale chamar no privado.</div>
          <div><strong>Moedas:</strong> o saldo que ele tem agora para trocar na loja.</div>
          <div><strong>Horas de live:</strong> horas feitas desde ${dm(cfg.inicio)}. É isso que vira ticket (1 a cada ${Number(cfg.horas_por_ticket) === 1 ? "hora" : cfg.horas_por_ticket + " horas"}).</div>
        </div>
      </div>

      <div class="duas-col">
        <div class="card">
          <div class="card__head"><h2>Últimos giros</h2><span class="muted">${numero(p.giros)} no mês</span></div>
          ${ultimos.length ? `<div style="overflow-x:auto"><table class="tabela"><thead><tr><th>Quando</th><th>TikTok</th><th>Ganhou</th></tr></thead><tbody>${ultimos.map((g) => `<tr>
            <td data-label="Quando">${dataHora(g.criado_em)}</td>
            <td><span class="criador-tt">@${esc(g.usuario)}</span></td>
            <td data-label="Ganhou">${g.raro ? `<span class="chip chip--ok">${esc(g.nome)}</span>` : `${numero(g.moedas)} moedas${g.convertido ? ' <span class="muted">(caiu no prêmio raro)</span>' : ""}`}</td>
          </tr>`).join("")}</tbody></table></div>` : '<div class="card__body muted">Ninguém girou ainda neste mês.</div>'}
        </div>
        <div class="card">
          <div class="card__head"><h2>Sem login <span class="chip">${numero(semLogin.length)}</span></h2><span class="muted">Não conseguem girar</span></div>
          <div class="card__body">${semLogin.length ? `<p class="muted" style="margin-bottom:.6rem">Esses streamers estão ativos, mas ainda não têm acesso à Área do Streamer. Crie o login deles na aba Streamers.</p><div style="display:flex;flex-wrap:wrap;gap:6px">${semLogin.map((u) => `<span class="chip">@${esc(u)}</span>`).join("")}</div>` : '<span class="muted">Todo mundo tem login.</span>'}</div>
        </div>
      </div>

      <div class="duas-col">
        <div class="card">
          <div class="card__head"><h2>Para entregar <span class="chip chip--live">${pend.length}</span></h2></div>
          <div data-rlista>${pend.length ? pend.map(item).join("") : '<div class="card__body muted">Nenhum pedido pendente.</div>'}</div>
        </div>
        <div class="card">
          <div class="card__head"><h2>Já entregue <span class="chip chip--ok">${feitos.length}</span></h2></div>
          <div data-rlista>${feitos.length ? feitos.map(item).join("") : '<div class="card__body muted">Nada entregue ainda.</div>'}</div>
        </div>
      </div>`;
  }
  // situação de cada streamer na roleta
  function situacaoRoleta(s) {
    const dias = s.ultimo_giro ? (Date.now() - new Date(s.ultimo_giro).getTime()) / 864e5 : null;
    if (dias != null && dias <= 3) return { ordem: 0, cls: "chip--ok", txt: "Girando" };
    if (dias != null) return { ordem: 1, cls: "", txt: "Parou de girar" };
    if (Number(s.tickets) > 0) return { ordem: 2, cls: "chip--live", txt: "Não girou ainda" };
    return { ordem: 3, cls: "", txt: "Sem tickets" };
  }
  function quandoFoi(ts) {
    const d = Math.floor((Date.now() - new Date(ts).getTime()) / 864e5);
    return d <= 0 ? "hoje" : d === 1 ? "ontem" : `há ${d} dias`;
  }
  let naoGiraramRoleta = [];
  $("r-painel").addEventListener("click", async (e) => {
    if (e.target.closest("#r-copiar-nao")) {
      const txt = naoGiraramRoleta.join(" ");
      try { await navigator.clipboard.writeText(txt); toast("Copiado! É só colar no grupo."); }
      catch (_) { await confirmar({ titulo: "Quem não girou", texto: "Copie a lista abaixo:", botao: "Fechar", campo: { label: "Lista", valor: txt } }); }
      return;
    }
    const bq = e.target.closest("#r-bloqueio");
    if (bq) {
      const bloquear = bq.dataset.bloq === "1";
      const ok = await confirmar(bloquear
        ? { titulo: "Bloquear a roleta?", texto: "Os streamers deixam de ver a aba Roleta e não conseguem girar nem trocar moedas até você liberar de novo.", botao: "Bloquear", perigo: true }
        : { titulo: "Liberar a roleta para os streamers?", texto: "A aba Roleta aparece para todos os streamers com login. Se for a primeira vez no mês, as horas de live passam a contar a partir de hoje.", botao: "Liberar agora" });
      if (!ok) return;
      bq.disabled = true;
      const { data, error } = await sb.rpc("roleta_definir_bloqueio", { p_bloquear: bloquear });
      if (error) { toast("Não deu para salvar. Tente de novo.", true); bq.disabled = false; return; }
      toast(bloquear ? "Roleta bloqueada para os streamers." : data && data.inicio_mudou ? "Roleta liberada! As horas contam a partir de hoje." : "Roleta liberada para os streamers!");
      document.querySelectorAll("[data-nav-roleta]").forEach((l) => { l.hidden = bloquear; });
      carregarRoleta();
      return;
    }
    const bz = e.target.closest("[data-rzerar]");
    if (bz) {
      const ok = await confirmar({ titulo: `Zerar @${bz.dataset.ruser}?`, texto: "Use quando a equipe pegar o streamer fazendo live AFK. Os tickets e as moedas que ele tem agora vão a zero e ele vê um aviso na roleta. As próximas lives voltam a contar normalmente. Não dá para desfazer pelo Painel.", botao: "Zerar tickets e moedas", perigo: true });
      if (!ok) return;
      bz.disabled = true;
      const { data, error } = await sb.rpc("roleta_zerar", { p_criador: bz.dataset.rzerar, p_motivo: "Live AFK" });
      if (error) { toast("Não deu para zerar. Tente de novo.", true); bz.disabled = false; return; }
      toast(`@${bz.dataset.ruser}: ${numero(data.tickets)} tickets e ${numero(data.moedas)} moedas zerados.`);
      carregarRoleta();
      return;
    }
    const b = e.target.closest("[data-racao]");
    if (!b) return;
    const id = Number(b.closest("[data-rped]").dataset.rped);
    const entregar = b.dataset.racao === "entregar";
    b.disabled = true;
    const { error } = await sb.from("loja_pedidos").update({ entregue: entregar, entregue_em: entregar ? new Date().toISOString() : null }).eq("id", id);
    if (error) { toast("Não deu para salvar. Tente de novo.", true); b.disabled = false; return; }
    toast(entregar ? "Marcado como entregue." : "Voltou para a lista de entrega.");
    carregarRoleta();
  });

  carregarStreamers();
  carregarAulas();
  carregarRanking();
  try {
    const a = localStorage.getItem("patox-admin-aba");
    if (a === "fechamento") carregarFechamento();
    if (a === "roleta") carregarRoleta();
  } catch (_) {}
})();
