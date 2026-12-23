/* Редактор файлов: список файлов и их текст хранятся в localStorage браузера
   (ключ "fe:files"). Подсветка по имени файла: .env, .yml/.yaml, crontab, остальное — конфиг. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  function load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function save(key, value) { try { localStorage.setItem(key, value); return true; } catch (e) { return false; } }

  function countLines(text) { return text ? text.replace(/\n$/, "").split("\n").length : 0; }

  /* ---- Подсветка синтаксиса: комментарии, ключи, числа, да/нет, строки ---- */
  function highlightValue(raw) {
    let v = esc(raw);
    v = v.replace(/("[^"]*")/g, '<span class="tk-s">$1</span>');
    v = v.replace(/\b(yes|no|true|false|on|off)\b(?![^<]*<\/span>)/gi, '<span class="tk-b">$1</span>');
    v = v.replace(/(^|[\s=:])(\d+)(?=\s|$|[;,])/g, '$1<span class="tk-n">$2</span>');
    return v;
  }

  function highlightLine(line, lang) {
    if (line.trim() === "") return "";
    if (/^\s*(#|\/\/)/.test(line)) return '<span class="tk-c">' + esc(line) + "</span>";

    if (lang === "env") {
      const m = line.match(/^(\s*)([A-Za-z_][\w]*)(=)(.*)$/);
      if (m) return esc(m[1]) + '<span class="tk-k">' + m[2] + "</span>" + m[3] + highlightValue(m[4]);
    }
    if (lang === "json") {
      const m = line.match(/^(\s*)("(?:[^"\\]|\\.)*")(\s*:)(.*)$/);
      if (m) return esc(m[1]) + '<span class="tk-k">' + esc(m[2]) + "</span>" + m[3] + highlightValue(m[4]);
      return highlightValue(line);
    }
    if (lang === "yaml") {
      const m = line.match(/^(\s*(?:-\s+)?)([A-Za-z_][\w.-]*)(:)(.*)$/);
      if (m) return esc(m[1]) + '<span class="tk-k">' + m[2] + "</span>" + m[3] + highlightValue(m[4]);
      return highlightValue(line);
    }
    if (lang === "cron") {
      const m = line.match(/^(\s*)((?:\S+\s+){5})(.*)$/);
      if (m) return esc(m[1]) + '<span class="tk-n">' + esc(m[2]) + "</span>" + esc(m[3]);
      return esc(line);
    }
    const m = line.match(/^(\s*)([A-Za-z_][\w.-]*)(\s+)(.*)$/);
    if (m) return esc(m[1]) + '<span class="tk-k">' + m[2] + "</span>" + m[3] + highlightValue(m[4]);
    return esc(line);
  }

  /** Язык подсветки по имени файла (запасной вариант, когда ядро не подключено). */
  function langOf(name) {
    const n = name.toLowerCase();
    if (n === ".env" || n.startsWith(".env.") || n.endsWith(".env")) return "env";
    if (/\.jsonc?$/.test(n)) return "json";
    if (/\.ya?ml$/.test(n)) return "yaml";
    if (n.includes("crontab") || n.endsWith(".cron")) return "cron";
    return "conf";
  }

  /** Подпись в «иконке файла»: расширение, а без него — первые буквы имени. */
  function extOf(name) {
    const i = name.lastIndexOf(".");
    const raw = i >= 0 && i < name.length - 1 ? name.slice(i + 1) : name.replace(/^\./, "");
    return (raw || "?").slice(0, 4).toUpperCase();
  }

  /* ---- Состояние и хранение ---- */
  const STORE = "fe:files";
  const state = { files: [], openId: null, minimized: [], confirmDelete: false, warned: false, toastTimer: null, delTimer: null };

  function readFiles() {
    try {
      const a = JSON.parse(load(STORE) || "[]");
      if (!Array.isArray(a)) return [];
      return a.filter((f) => f && typeof f.id === "string" && typeof f.name === "string")
        .map((f) => ({ id: f.id, name: f.name, path: typeof f.path === "string" ? f.path : "", text: typeof f.text === "string" ? f.text : "", desc: typeof f.desc === "string" ? f.desc : "" }));
    } catch (e) { return []; }
  }
  state.files = readFiles();

  function persist() {
    if (!save(STORE, JSON.stringify(state.files)) && !state.warned) {
      state.warned = true;
      toast("Браузер не даёт сохранить файлы: после закрытия страницы они пропадут");
    }
  }

  const getFile = (id) => state.files.find((f) => f.id === id);
  const newId = () => "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---- Карточки и поиск ---- */
  const grid = $("grid");

  function renderCards(query) {
    const q = (query || "").trim().toLowerCase();
    const list = state.files.filter((f) => !q || (f.name + " " + f.path + " " + (f.desc || "")).toLowerCase().includes(q));

    grid.innerHTML = list.map((f) => `
      <div class="box" data-pos="card:${f.id}"><div class="card" data-id="${f.id}">
        <span class="card__head">
          <span class="grip" title="Перетащить">⠿</span>
          <span class="card__ext" aria-hidden="true">${esc(extOf(f.name))}</span>
          <span class="card__titles">
            <input class="card__name card__input" data-field="name" maxlength="60" value="${attr(f.name)}" aria-label="Название" autocomplete="off" spellcheck="false">
            ${f.path ? `<span class="card__path">${esc(f.path)}</span>` : ""}
          </span>
        </span>
        <input class="card__desc card__input" data-field="desc" maxlength="200" value="${attr(f.desc || "")}" placeholder="Добавить описание" aria-label="Описание" autocomplete="off">
        <span class="card__meta">${f.text ? `<span><b>${countLines(f.text)}</b> строк</span>` : "<span>пусто</span>"}</span>
        <span class="card__actions"><button class="btn btn--sm act-open" type="button">Открыть</button><button class="btn btn--sm tile-del" type="button" aria-label="Удалить"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/></svg></button></span>
      </div></div>`).join("");

    const empty = $("empty");
    empty.hidden = list.length > 0;
    empty.textContent = state.files.length
      ? "Ничего не найдено. Попробуйте другое название."
      : "Файлов пока нет. Нажмите «Новый файл» и вставьте код. Уже есть резервная копия? Загрузите её внизу страницы.";
  }

  grid.addEventListener("click", (e) => {
    const b = e.target.closest(".act-open");
    if (b) openFile(b.closest(".card").dataset.id);
  });
  const attr = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  grid.addEventListener("dblclick", (e) => {
    const card = e.target.closest(".card");
    if (card && !e.target.closest("input, button")) openFile(card.dataset.id);
  });
  /* название и описание правятся прямо на плитке */
  grid.addEventListener("input", (e) => {
    const field = e.target.dataset.field;
    if (!field) return;
    const card = e.target.closest(".card"), f = getFile(card.dataset.id), v = e.target.value;
    if (field === "name") {
      if (!v.trim()) return;
      f.name = v.trim();
      card.querySelector(".card__ext").textContent = extOf(f.name);
    } else f.desc = v;
    persist();
  });
  grid.addEventListener("change", (e) => {
    if (e.target.dataset.field === "name") e.target.value = getFile(e.target.closest(".card").dataset.id).name;
  });
  grid.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset.field) e.target.blur(); });
  /* перетаскивание: плитки меняются местами в сетке и не перекрываются */
  [grid, $("lintList")].forEach((list) => list.addEventListener("pointerdown", (e) => {
    const box = e.target.closest(".box");
    if (!box || e.button !== 0 || e.target.closest("input, .act-open, .tile-del")) return;
    if (e.pointerType !== "mouse" && !e.target.closest(".grip")) return;
    const sx = e.clientX, sy = e.clientY;
    let dragging = false, last = null, ghost = null, start = null;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ms = calm ? 0 : 260, ease = "cubic-bezier(.2,.8,.2,1)";
    const move = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      if (!dragging) {
        /* «поднятая» копия плитки летит за курсором, а в сетке остаётся место под неё */
        start = box.getBoundingClientRect();
        ghost = box.cloneNode(true);
        ghost.classList.add("ghost");
        ghost.style.cssText = "left:" + start.left + "px;top:" + start.top + "px;width:" + start.width + "px;height:" + start.height + "px";
        const inputs = box.querySelectorAll("input");
        ghost.querySelectorAll("input").forEach((el, i) => { el.value = inputs[i].value; });
        document.body.appendChild(ghost);
        document.body.classList.add("is-dragging");
        getSelection().removeAllRanges();
        box.classList.add("is-drag");
      }
      dragging = moved = true;
      ghost.style.transform = "translate(" + (ev.clientX - sx) + "px," + (ev.clientY - sy) + "px)";
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const over = hit && hit.closest(".box");
      if (over && over.parentNode === list && over !== box && over !== last && !over.getAnimations().length) {
        const all = Array.from(list.children);
        const before = all.map((el) => el.getBoundingClientRect());
        list.insertBefore(box, all.indexOf(box) < all.indexOf(over) ? over.nextSibling : over);
        /* соседи плавно переезжают на новые места */
        all.forEach((el, i) => {
          const now = el.getBoundingClientRect(), dx = before[i].left - now.left, dy = before[i].top - now.top;
          if (dx || dy) el.animate([{ transform: "translate(" + dx + "px," + dy + "px)" }, { transform: "none" }], { duration: ms, easing: ease });
        });
      }
      last = over;
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      if (!dragging) return;
      const end = box.getBoundingClientRect(), fly = ghost;
      const land = () => { fly.remove(); box.classList.remove("is-drag"); };
      document.body.classList.remove("is-dragging");
      fly.classList.add("is-landing");
      fly.animate([{ transform: fly.style.transform }, { transform: "translate(" + (end.left - start.left) + "px," + (end.top - start.top) + "px)" }], { duration: ms, easing: ease, fill: "forwards" }).finished.then(land, land);
      if (list !== grid) {
        save("fe:order", JSON.stringify(Array.from(list.querySelectorAll(".tile"), (t) => state.openId + ":" + tileName(t.dataset.key, lint.groups[t.dataset.key]))));
        return;
      }
      const order = Array.from(grid.querySelectorAll(".card"), (c) => getFile(c.dataset.id));
      const shown = new Set(order);
      let i = 0;
      state.files = state.files.map((f) => shown.has(f) ? order[i++] : f);
      persist();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  }));
  $("search").addEventListener("input", (e) => renderCards(e.target.value));

  /* ---- Диалог «Новый файл» ---- */
  const newOverlay = $("newOverlay");
  const newForm = $("newForm");

  function openNew() {
    newForm.reset();
    newOverlay.hidden = false;
    $("newName").focus();
  }
  function closeNew() { newOverlay.hidden = true; }

  $("btnNew").addEventListener("click", openNew);
  $("newCancel").addEventListener("click", closeNew);
  newOverlay.addEventListener("mousedown", (e) => { if (e.target === newOverlay) closeNew(); });
  newForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("newName").value.trim();
    if (!name) return;
    const f = { id: newId(), name: name, path: $("newPath").value.trim(), text: "" };
    state.files.push(f);
    persist();
    closeNew();
    $("search").value = "";
    renderCards();
    openFile(f.id);
  });

  /* ---- Окно файла ---- */
  const overlay = $("overlay");
  const win = $("win");
  const editor = $("editor");
  const gutter = $("gutter");
  const hl = $("hl");
  const btnDelete = $("btnDelete");

  /** Номера строк и подсветка под текущим текстом. */
  function updateView() {
    const f = getFile(state.openId);
    if (!f) return;
    const lines = editor.value.split("\n");
    state.kind = kindOf(f, editor.value);
    renderTitle(f);
    const lang = state.kind ? state.kind.lang : langOf(f.name);
    const sev = lineSeverity();
    gutter.innerHTML = lines.map((_, i) => sev[i + 1] ? `<span class="g g--${sev[i + 1]}">${i + 1}</span>` : String(i + 1)).join("\n") + "\n";
    hl.innerHTML = lines.map((line, i) => {
      const h = highlightLine(line, lang);
      return h && sev[i + 1] ? `<span class="sq sq--${sev[i + 1]}">${h}</span>` : h;
    }).join("\n") + "\n";
    syncScroll();
    applyMd(f);
  }

  function syncScroll() {
    gutter.scrollTop = editor.scrollTop;
    hl.scrollTop = editor.scrollTop;
    hl.scrollLeft = editor.scrollLeft;
  }

  function updateStatus() {
    const k = state.kind;
    $("stInfo").textContent = (k ? k.label + (k.auto ? " (авто) · " : " · ") : "") +
      countLines(editor.value) + " строк · " + editor.value.length + " симв.";
  }

  editor.addEventListener("input", () => {
    const f = getFile(state.openId);
    if (!f) return;
    f.text = editor.value;
    persist();
    updateView();
    updateStatus();
    scheduleLint();
  });
  editor.addEventListener("scroll", syncScroll);
  // Tab вставляет отступ из четырёх пробелов, а не уводит фокус.
  editor.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    editor.setRangeText("    ", editor.selectionStart, editor.selectionEnd, "end");
    editor.dispatchEvent(new Event("input"));
  });

  function resetConfirm() {
    state.confirmDelete = false;
    clearTimeout(state.delTimer);
    btnDelete.textContent = "Удалить";
  }

  /** Тип файла от ядра: { lang, ext, auto, label } или null, если ядро не подключено
      (или не умеет определять). Без ядра расширение и тип не определяются. */
  const LANGS = ["conf", "env", "yaml", "cron", "json"];
  function kindOf(f, text) {
    if (!lint.detectors.length) return null;
    for (const det of lint.detectors) {
      try {
        const r = det({ text: text, name: f.name, path: f.path });
        if (r && typeof r === "object" && LANGS.includes(r.lang))
          return { lang: r.lang, ext: String(r.ext || "").replace(/^\./, "").slice(0, 8).toUpperCase(),
                   name: r.name ? String(r.name).slice(0, 16) : "",
                   auto: !!r.auto, label: r.label ? String(r.label) : r.lang,
                   content: (LANGS.includes(r.content) || r.content === "other") ? r.content : null };
      } catch (e) { /* упавший определитель пропускаем */ }
    }
    return null;
  }

  const LANG_NAME = { conf: "конфиг", env: "ENV", yaml: "YAML", cron: "cron", json: "JSON", other: "не конфиг (HTML, скрипт или текст)" };
  const MSG_NO_DETECT = "В коде отсутствует алгоритм определения расширения файла";
  const MSG_MISMATCH  = "Расширение не соответствует написанному коду";
  const MSG_NO_EXT    = "Ядро не сообщает расширение или имя файла";

  /** Состояние расширения:
        ok        — кода нет или всё совпадает (обычный цвет);
        no-detect — код есть, а ядра или алгоритма определения в нём нет;
        no-ext    — ядро есть, но не вернуло ни расширение, ни имя файла;
        mismatch  — ядро определило, что код написан не под это расширение. */
  function extStatus(f, text) {
    // Markdown — это текст статьи: примеры конфигов внутри него не должны давать «несоответствие»
    if (!text.trim() || /\.(md|markdown)$/i.test(f.name.trim())) return { type: "ok" };
    const k = state.kind;
    if (!k) return { type: "no-detect" };
    if (!k.ext && !k.name) return { type: "no-ext" };
    if (k.content && k.content !== k.lang) return { type: "mismatch", have: k.lang, want: k.content };
    // nginx и sshd_config оба «конфиг», поэтому отдельно сверяем программу по названию и по коду
    const where = (f.name + " " + (f.path || "")).toLowerCase();
    const sshd = /^[ \t]*(PermitRootLogin|PasswordAuthentication|PubkeyAuthentication|PermitEmptyPasswords|KbdInteractiveAuthentication|X11Forwarding|MaxAuthTries|AllowUsers|ClientAliveInterval|UsePAM|Subsystem)[ \t]+[^\s;{]+[ \t]*$/im.test(text);
    const nginx = /^[ \t]*(server|http|upstream|events|location[ \t][^\n{]*)[ \t]*\{/m.test(text);
    if (/nginx|\.vhost\b/.test(where) && sshd && !nginx) return { type: "mismatch", have: "nginx", want: "sshd_config" };
    if (/sshd?_config/.test(where) && nginx && !sshd) return { type: "mismatch", have: "sshd_config", want: "nginx" };
    return { type: "ok" };
  }

  /** Заголовок окна: бейдж расширения (красный при проблеме) и плашка с пояснением сверху. */
  let autoView = false;
  let mdRead = false, mdAllowed = false, mdBlocks = {};   // переключатель «Код / Статья» включает ядро: article: true
  function applyMd(f) {
    const md = mdAllowed, read = md && mdRead;
    const sw = $("mdSwitch"), view = $("mdView");
    sw.hidden = !md;
    sw.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.md === "1") === read)));
    view.hidden = !read;
    win.classList.toggle("is-md-read", read);
    if (!read) return;
    view.innerHTML = mdToHtml(editor.value);
    // блоки ```тип, которые ядро рисует само: FileLint.ui → blocks: { тип: (source, box, api) => {} }
    view.querySelectorAll("pre[data-lang]").forEach((pre) => {
      const lang = pre.dataset.lang;
      if (!Object.prototype.hasOwnProperty.call(mdBlocks, lang)) return;
      const box = document.createElement("div");
      try { mdBlocks[lang](pre.textContent, box, { toast: (m) => toast(String(m)) }); pre.replaceWith(box); }
      catch (e) { toast("Ошибка в ядре: " + e.message); }
    });
  }
  $("mdSwitch").addEventListener("click", (e) => {
    const b = e.target.closest("button"), f = getFile(state.openId);
    if (!b || !f) return;
    mdRead = b.dataset.md === "1";
    applyMd(f);
    $("mdView").scrollTop = 0;
  });

  /* Markdown → HTML. Весь текст сначала экранируется, ссылки только http(s). */
  function mdInline(t) {
    const keep = [], hold = (h) => "\u0000" + (keep.push(h) - 1) + "\u0000";
    t = t.replace(/\u0000/g, "").replace(/`([^`]+)`/g, (_, c) => hold("<code>" + esc(c) + "</code>"));
    t = t.replace(/!?\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_, a, u) =>
      hold('<a href="' + esc(u).replace(/"/g, "&quot;") + '" target="_blank" rel="noopener">' + esc(a || u) + "</a>"));
    t = esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*([^*\s][^*]*)\*/g, "<em>$1</em>").replace(/~~(.+?)~~/g, "<s>$1</s>");
    return t.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
  }
  function mdToHtml(src) {
    const L = src.replace(/\r/g, "").split("\n"), out = [];
    const item = /^\s*([-*+]|\d+[.)])\s+(.*)$/;
    const block = /^(\s*```|#{1,6}\s|\s*>|\s*([-*+]|\d+[.)])\s)/;
    const cells = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => mdInline(c.trim()));
    for (let i = 0; i < L.length;) {
      const l = L[i];
      let m;
      if (/^\s*```/.test(l)) {
        const c = [], lang = (l.match(/^\s*```\s*([\w-]+)/) || [])[1];
        for (i++; i < L.length && !/^\s*```/.test(L[i]); i++) c.push(L[i]);
        i++;
        out.push("<pre" + (lang ? ' data-lang="' + lang.toLowerCase() + '"' : "") + "><code>" + esc(c.join("\n")) + "</code></pre>");
      } else if ((m = l.match(/^(#{1,6})\s+(.*)$/))) {
        out.push("<h" + m[1].length + ">" + mdInline(m[2]) + "</h" + m[1].length + ">"); i++;
      } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) {
        out.push("<hr>"); i++;
      } else if (/^\s*>/.test(l)) {
        const q = [];
        while (i < L.length && /^\s*>/.test(L[i])) q.push(L[i++].replace(/^\s*>\s?/, ""));
        out.push("<blockquote>" + mdToHtml(q.join("\n")) + "</blockquote>");
      } else if ((m = l.match(item))) {
        const tag = /\d/.test(m[1]) ? "ol" : "ul", li = [], start = parseInt(m[1], 10);
        while (i < L.length && (m = L[i].match(item))) { li.push("<li>" + mdInline(m[2]) + "</li>"); i++; }
        out.push("<" + tag + (start > 1 ? ' start="' + start + '"' : "") + ">" + li.join("") + "</" + tag + ">");
      } else if (l.includes("|") && /^[\s|:-]*-[\s|:-]*$/.test(L[i + 1] || "")) {
        let h = "<table><tr>" + cells(l).map((c) => "<th>" + c + "</th>").join("") + "</tr>";
        for (i += 2; i < L.length && L[i].includes("|"); i++) h += "<tr>" + cells(L[i]).map((c) => "<td>" + c + "</td>").join("") + "</tr>";
        out.push(h + "</table>");
      } else if (!l.trim()) i++;
      else {
        const p = [l];
        for (i++; i < L.length && L[i].trim() && !block.test(L[i]); i++) p.push(L[i]);
        out.push("<p>" + mdInline(p.join(" ")) + "</p>");
      }
    }
    return out.join("");
  }

  function renderTitle(f) {
    const k = state.kind;
    const st = extStatus(f, editor.value);
    const bad = st.type !== "ok";
    const e = /\.(md|markdown)$/i.test(f.name.trim()) ? "MD" : k ? (k.ext || k.name) : "";   // только то, что сообщило ядро: расширение, а без него — имя
    $("winTitle").innerHTML = '<span class="win__ext' + (bad ? " win__ext--bad" : "") + '"' +
      (e ? "" : " hidden") + ">" + esc(e) + "</span>" + esc(f.name);

    const w = $("extWarn");
    w.hidden = !bad;
    if (st.type === "no-detect") w.textContent = MSG_NO_DETECT;
    else if (st.type === "no-ext") w.textContent = MSG_NO_EXT;
    else if (st.type === "mismatch")
      w.innerHTML = esc(MSG_MISMATCH) + "<small>Файл: " + esc(e || f.name) +
        " · код похож на: " + esc(LANG_NAME[st.want] || st.want) + "</small>";
  }

  /* Изменение расположения файла прямо в окне: Enter или уход фокуса — сохранить, Esc — отмена. */
  const stPath = $("stPath");
  function commitPath() {
    const f = getFile(state.openId);
    if (!f) return;
    const v = stPath.value.trim();
    stPath.value = v;
    if (v === f.path) return;
    f.path = v;
    persist();
    renderCards($("search").value);
    runLint();
    toast(v ? "Путь изменён" : "Путь очищен");
  }
  stPath.addEventListener("change", commitPath);
  stPath.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); stPath.blur(); }
    else if (e.key === "Escape") {
      e.stopPropagation();
      const f = getFile(state.openId);
      stPath.value = f ? f.path : "";
      stPath.blur();
    }
  });

  function openFile(id) {
    const f = getFile(id);
    if (!f) return;

    state.minimized = state.minimized.filter((x) => x !== id);
    renderDock();

    state.openId = id;
    useCore();
    mdRead = false;
    autoView = true;   // ядро может один раз при открытии выбрать вид окна
    const noLint = load("fe:lint") === "0";
    win.classList.toggle("is-nolint", noLint);
    $("btnLint").setAttribute("aria-pressed", !noLint);
    resetConfirm();
    $("stPath").value = f.path;
    editor.value = f.text;
    updateView();
    updateStatus();
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    editor.scrollTop = 0;
    editor.scrollLeft = 0;
    syncScroll();
    if (location.hash !== "#" + id) location.hash = id;
    if (f.text) win.focus(); else editor.focus();
    runLint();
  }

  function closeWindow() {
    [...notes.keys()].forEach(closeNote);
    overlay.hidden = true;
    document.body.style.overflow = "";
    win.classList.remove("is-zoom");
    state.openId = null;
    resetConfirm();
    if (location.hash) {
      try { history.replaceState(null, "", location.pathname + location.search); }
      catch (e) { try { location.hash = ""; } catch (e2) { /* ничего */ } }
    }
    renderCards($("search").value);
  }

  /** Жёлтая кнопка: убирает окно и кладёт значок файла в док. */
  function minimizeWindow() {
    const id = state.openId;
    if (!id) return;
    if (!state.minimized.includes(id)) state.minimized.push(id);
    closeWindow();
    renderDock();
  }

  /** Зелёная кнопка: окно на весь экран и обратно. */
  function toggleZoom() { win.classList.toggle("is-zoom"); }

  function renderDock() {
    const dock = $("dock");
    dock.hidden = state.minimized.length === 0;
    dock.innerHTML = state.minimized.map((id) => {
      const f = getFile(id);
      return `<button class="dock__item" type="button" data-id="${id}">
                <span class="card__ext" aria-hidden="true">${esc(extOf(f.name))}</span>${esc(f.name)}
              </button>`;
    }).join("");
  }
  $("dock").addEventListener("click", (e) => {
    const item = e.target.closest(".dock__item");
    if (item) openFile(item.dataset.id);
  });

  $("btnClose").addEventListener("click", closeWindow);
  $("btnMin").addEventListener("click", minimizeWindow);
  $("btnZoom").addEventListener("click", toggleZoom);
  overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) closeWindow(); });

  /* Удаление в два шага: первое нажатие просит подтверждения. */
  btnDelete.addEventListener("click", () => {
    if (!state.confirmDelete) {
      state.confirmDelete = true;
      btnDelete.textContent = "Точно удалить?";
      state.delTimer = setTimeout(resetConfirm, 3000);
      return;
    }
    const id = state.openId;
    resetConfirm();
    state.files = state.files.filter((f) => f.id !== id);
    state.minimized = state.minimized.filter((x) => x !== id);
    persist();
    closeWindow();
    renderDock();
    toast("Файл удалён");
  });

  /* ---- Копирование и уведомления ---- */
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => { t.hidden = true; }, 2500);
  }

  function copyText(text) {
    const done = () => toast("Скопировано");
    const fail = () => {
      toast("Не удалось скопировать — выделите текст вручную");
      editor.focus();
      editor.select();
    };
    const legacy = () => {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        ok ? done() : fail();
      } catch (e) { fail(); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, legacy);
    } else legacy();
  }

  $("btnCopy").addEventListener("click", () => {
    if (!editor.value) { toast("В файле пока нет кода"); return; }
    copyText(editor.value);
  });

  /* ==========================================================================
     УЗЕЛ ПРОВЕРКИ
     Конвейер готов, правил здесь нет. Ядро — это функция, которая получает
     контекст и возвращает список проблем (можно вернуть Promise).

       ctx      = { text, lang, auto, ext, name, path }
                  lang: "conf" | "env" | "yaml" | "cron" | "json"
                  auto, ext — приходят из определителя ядра (FileLint.detect);
                        без ядра: auto = false, ext = ""
       проблема = { line, col?, severity, message, rule? }
                  line, col — с 1; severity: "error" | "warning" | "info"

     Подключение:  FileLint.register(function (ctx) { return [ ... ]; });
     Определение типа и расширения (только из ядра, без ядра не работает):
                   FileLint.detect(function ({ text, name, path }) {
                     return { lang, ext, name, auto, label, content };
                     // ext — расширение без точки; name — имя файла (показывается, когда
                     // расширения нет, например .env или crontab). Нужно одно из двух:
                     // если ядро не вернуло ни того ни другого, сверху плашка
                     // «Ядро не сообщает расширение или имя файла».
                     // content — тип, угаданный по самому коду.
                     // Если content != lang (тип по имени), бейдж краснеет и сверху
                     // появляется «Расширение не соответствует написанному коду».
                   });
     Код есть, а ядра или определителя нет — бейдж красный и плашка
     «В коде отсутствует алгоритм определения расширения файла».
     Проверка запускается при открытии файла и через 250 мс после правки.
     Если ядро упадёт — панель покажет это ошибкой, а не сломает редактор.
     ========================================================================== */
  const SEV = ["error", "warning", "info"];
  const lint = { uis: [], cores: [], detectors: [], diags: [], demo: false, timer: null, run: 0, ms: null,
                 filter: { error: true, warning: true, info: true } };

  const DEMO = [
    { line: 2, col: 1, severity: "error",   message: "Пример ошибки: строка не распознана", rule: "demo/error" },
    { line: 3, col: 8, severity: "warning", message: "Пример предупреждения: сомнительное значение", rule: "demo/warning" },
    { line: 5, col: 1, severity: "info",    message: "Пример заметки: можно упростить", rule: "demo/info" }
  ];

  function normalize(list, max) {
    return (Array.isArray(list) ? list : []).filter((d) => d && typeof d === "object").map((d) => ({
      line: Math.min(Math.max(parseInt(d.line, 10) || 1, 1), max),
      col: Math.max(parseInt(d.col, 10) || 1, 1),
      severity: SEV.includes(d.severity) ? d.severity : "error",
      message: String(d.message == null ? "" : d.message),
      rule: d.rule ? String(d.rule) : "",
      about: d.about ? String(d.about) : "",
      fix: Array.isArray(d.fix) ? d.fix : null
    })).map((d) => { d.expect = editor.value.split("\n")[d.line - 1]; if (!d.fix && window.FileLintFix) {
      try { d.fix = window.FileLintFix(d, d.expect || ""); } catch (e) { /* без вариантов */ }
    } return d; }).sort((a, b) => a.line - b.line || a.col - b.col || SEV.indexOf(a.severity) - SEV.indexOf(b.severity));
  }

  /** Самая серьёзная проблема на каждой строке: { номер_строки: severity }. */
  function lineSeverity() {
    const out = {};
    lint.diags.forEach((d) => {
      if (!out[d.line] || SEV.indexOf(d.severity) < SEV.indexOf(out[d.line])) out[d.line] = d.severity;
    });
    return out;
  }

  function setDiags(list) {
    const all = normalize(list, Math.max(editor.value.split("\n").length, 1));
    // подбор значения не показываем там, где на строке уже есть ошибка или предупреждение
    lint.diags = all.filter((d) => d.rule !== "tip/value" || !all.some((t) => t.line === d.line && t.severity !== "info"));
    renderLint();
    updateView();
  }

  function runLint() {
    if (compiling) return;
    clearTimeout(lint.timer);
    useCore();
    renderUi();
    const f = getFile(state.openId);
    if (!f) return;
    if (/\.(md|markdown)$/i.test(f.name.trim()) && coreFor(f) === "*") { lint.run++; lint.ms = null; setDiags([]); return; }
    if (!lint.cores.length) { lint.ms = null; setDiags(lint.demo ? DEMO : []); return; }
    const id = ++lint.run;
    const kind = kindOf(f, editor.value);
    const ctx = { text: editor.value, lang: kind ? kind.lang : langOf(f.name), auto: kind ? kind.auto : false,
                  ext: kind ? kind.ext.toLowerCase() : "", name: f.name, path: f.path };
    const t0 = performance.now();
    Promise.all(lint.cores.map((core) =>
      Promise.resolve().then(() => core(ctx)).catch((e) =>
        [{ line: 1, severity: "error", message: "Ядро проверки упало: " + (e && e.message || e), rule: "core" }])
    )).then((parts) => {
      if (id !== lint.run) return;            // пришёл устаревший результат
      lint.ms = Math.round(performance.now() - t0);
      setDiags([].concat.apply([], parts));
    });
  }
  function scheduleLint() { clearTimeout(lint.timer); lint.timer = setTimeout(runLint, 250); }

  window.FileLint = {
    ui: function (u) { if (u) { lint.uis.push(u); if (!compiling) renderUi(); } },
    register: function (core) { if (typeof core === "function") { lint.cores.push(core); runLint(); } },
    /* Определитель типа и расширения. Без него (без ядра) тип и расширение не определяются. */
    detect: function (fn) { if (typeof fn === "function") { lint.detectors.push(fn); refreshKind(); } },
    run: runLint
  };
  function refreshKind() { if (state.openId) { updateView(); updateStatus(); } }

  function renderLint() {
    const n = { error: 0, warning: 0, info: 0 };
    lint.diags.forEach((d) => n[d.severity]++);
    SEV.forEach((k) => { $("c" + k[0].toUpperCase() + k.slice(1)).textContent = n[k]; });

    const connected = lint.cores.length > 0;
    $("lintState").textContent = connected
      ? (lint.diags.length ? "найдено: " + lint.diags.length : "замечаний нет") + (lint.ms != null ? " · " + lint.ms + " мс" : "")
      : (lint.demo ? "макет" : "ядро не подключено");
    $("btnLint").textContent = "Проверка" + (lint.diags.length ? " · " + lint.diags.length : "");
    $("lintNote").hidden = !(lint.demo && !connected);

    const shown = lint.diags.filter((d) => lint.filter[d.severity]);
    lint.shown = shown;
    lint.groups = {};
    shown.forEach((d) => {
      const key = /^sshd-(default|allow-users)$/.test(d.rule) ? "file" : "L" + d.line;
      (lint.groups[key] = lint.groups[key] || []).push(d);
    });
    const ids = Object.keys(lint.groups);
    let order = [];
    try { order = JSON.parse(load("fe:order") || "[]"); } catch (e) { order = []; }
    const rank = (key) => { const i = order.indexOf(state.openId + ":" + tileName(key, lint.groups[key])); return i < 0 ? 1e9 : i; };
    ids.sort((a, b) => rank(a) - rank(b));
    const hid = (key) => state.openId + ":" + tileName(key, lint.groups[key]);
    const gone = ids.filter((key) => hidden.has(hid(key))).length;
    $("lintList").innerHTML = (gone ? `<li><button class="link-btn restore" type="button">Вернуть удалённые плитки (${gone})</button></li>` : "") + ids.filter((key) => !hidden.has(hid(key))).map((key) => {
      const g = lint.groups[key];
      const top = g.slice().sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity))[0];
      return `<li class="box" data-pos="tile:${esc(hid(key))}"><span class="tilebar"><span class="grip" title="Перетащить">⠿</span></span><button class="diag tile diag--${top.severity}" type="button" data-key="${key}">
        <span class="diag__sev" aria-hidden="true"></span>
        <span class="diag__main"><span class="diag__msg">${esc(tileName(key, g))}</span>
        <span class="diag__meta"><span>${key === "file" ? "весь файл" : "строка " + g[0].line}</span>${g.length > 1 ? `<span>пунктов: ${g.length}</span>` : ""}</span></span>
      </button><span class="card__actions tile__actions"><button class="btn btn--sm act-open" type="button">Открыть</button>${key === "file" ? "" : `<button class="btn btn--sm tile-del" type="button" aria-label="Удалить строку"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/></svg></button>`}</span></li>`;
    }).join("");
        notes.forEach((w, key) => fillNote(key));

    const empty = $("lintEmpty");
    if (!connected && !lint.demo) {
      empty.innerHTML = "<strong>Ядро не подключено</strong><p>Загрузите файл с кодом проверки кнопкой «Загрузить ядро» в шапке сайта. Ошибки появятся здесь, а проблемные строки подсветятся в редакторе.</p><button id=\"lintDemoOn\" class=\"btn\" type=\"button\">Показать макет</button>";
    } else if (!lint.diags.length) {
      empty.innerHTML = "<strong>Всё чисто</strong><p>Ядро не нашло замечаний.</p>";
    } else if (!shown.length) {
      empty.innerHTML = "<strong>Скрыто фильтрами</strong><p>Включите нужные типы выше.</p>";
    }
    empty.hidden = shown.length > 0;
  }

  /* ---- Перетаскивание, порядок наложения, окна описаний, подтверждение ---- */
  const POS_KEY = "fe:pos";
  let pos = {}, top = 60, moved = false;
  try { pos = JSON.parse(load(POS_KEY) || "{}") || {}; } catch (e) { pos = {}; }
  const notes = new Map();      // ключ плитки -> окно
  const hidden = new Set();     // удалённые плитки проверки (до перезагрузки)

  function place(el) {
    const p = pos[el.dataset.pos];
    if (p) { el.style.translate = p.x + "px " + p.y + "px"; el.style.zIndex = 2; }
  }
  const raise = (el) => { el.style.zIndex = ++top; };

  /* Тянуть можно за значок ⠿ или заголовок, мышью — за любое место плитки. */
  let zTile = 2;
  document.addEventListener("pointerdown", (e) => {
    moved = false;
    const win_ = e.target.closest(".note-win, .win");
    if (e.target.closest(".note-win")) raise(win_);
    if (e.button !== 0) return;
    const box = e.target.closest(".box");
    if (box) return;
    let el = null;
    if (box) {
      if (e.target.closest(".tile-del") || (e.pointerType !== "mouse" && !e.target.closest(".grip"))) return;
      el = box;
    } else {
      const bar = e.target.closest(".note-win__bar, .win__bar");
      if (!bar || e.target.closest("button") || win.classList.contains("is-zoom") && bar.classList.contains("win__bar")) return;
      el = bar.parentNode;
    }
    const at = (el.style.translate || "0px 0px").split(" ").map((v) => parseFloat(v) || 0);
    const x0 = at[0], y0 = at[1] || 0, r = el.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    const move = (ev) => {
      let dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      // не даём утащить за край экрана
      dx = Math.min(Math.max(dx, 60 - r.right), window.innerWidth - 60 - r.left);
      dy = Math.min(Math.max(dy, -r.top), window.innerHeight - 40 - r.top);
      el.style.translate = (x0 + dx) + "px " + (y0 + dy) + "px";
      if (box) el.style.zIndex = ++zTile;
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      if (!moved || !box) return;
      const p = el.style.translate.split(" ").map((v) => parseFloat(v) || 0);
      pos[el.dataset.pos] = { x: p[0], y: p[1] || 0 };
      save(POS_KEY, JSON.stringify(pos));
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });
  // после перетаскивания плитка не должна открываться
  document.addEventListener("click", (e) => {
    if (moved && e.target.closest(".box")) { e.stopPropagation(); e.preventDefault(); }
    moved = false;
  }, true);
  document.addEventListener("dragstart", (e) => { if (e.target.closest(".box")) e.preventDefault(); });

  /* Ширина окна файла: тянуть за левый или правый край, двойной клик по краю — как было */
  const WIDTH_KEY = "fe:winw";
  const clampW = (w) => Math.round(Math.max(Math.min(360, window.innerWidth - 16), Math.min(w, window.innerWidth - 16)));
  function setWinWidth(w) {
    win.classList.toggle("is-resized", w > 0);
    if (w > 0) win.style.setProperty("--win-w", clampW(w) + "px");
  }
  setWinWidth(+load(WIDTH_KEY) || 0);
  [-1, 1].forEach((side) => {
    const h = document.createElement("div");
    h.className = "win__size win__size--" + (side < 0 ? "l" : "r");
    h.title = "Потяните, чтобы изменить ширину";
    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const sx = e.clientX, w0 = win.getBoundingClientRect().width;
      const at = (win.style.translate || "0px 0px").split(" ").map((v) => parseFloat(v) || 0);
      h.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const w = clampW(w0 + side * (ev.clientX - sx));
        setWinWidth(w);
        // окно стоит по центру, поэтому сдвигаем его: противоположный край не двигается
        win.style.translate = (at[0] + side * (w - w0) / 2) + "px " + (at[1] || 0) + "px";
      };
      const up = () => {
        h.removeEventListener("pointermove", move);
        h.removeEventListener("lostpointercapture", up);
        save(WIDTH_KEY, String(Math.round(win.getBoundingClientRect().width)));
      };
      h.addEventListener("pointermove", move);
      h.addEventListener("lostpointercapture", up);
    });
    h.addEventListener("dblclick", () => { setWinWidth(0); win.style.translate = ""; save(WIDTH_KEY, "0"); });
    win.appendChild(h);
  });

  /* Высота окна: тянуть за верхний или нижний край */
  const HEIGHT_KEY = "fe:winh";
  const clampH = (h) => Math.round(Math.max(Math.min(280, window.innerHeight - 16), Math.min(h, window.innerHeight - 16)));
  function setWinHeight(h) {
    win.classList.toggle("is-tall", h > 0);
    if (h > 0) win.style.setProperty("--win-h", clampH(h) + "px");
  }
  setWinHeight(+load(HEIGHT_KEY) || 0);
  [-1, 1].forEach((side) => {
    const h = document.createElement("div");
    h.className = "win__vsize win__vsize--" + (side < 0 ? "t" : "b");
    h.title = "Потяните, чтобы изменить высоту";
    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const sy = e.clientY, r0 = win.getBoundingClientRect();
      h.setPointerCapture(e.pointerId);
      const move = (ev) => {
        setWinHeight(clampH(r0.height + side * (ev.clientY - sy)));
        // противоположный край остаётся на месте
        const r = win.getBoundingClientRect();
        const at = (win.style.translate || "0px 0px").split(" ").map((v) => parseFloat(v) || 0);
        const fix = side > 0 ? r0.top - r.top : r0.bottom - r.bottom;
        win.style.translate = at[0] + "px " + ((at[1] || 0) + fix) + "px";
      };
      const up = () => {
        h.removeEventListener("pointermove", move);
        h.removeEventListener("lostpointercapture", up);
        save(HEIGHT_KEY, String(Math.round(win.getBoundingClientRect().height)));
      };
      h.addEventListener("pointermove", move);
      h.addEventListener("lostpointercapture", up);
    });
    h.addEventListener("dblclick", () => { setWinHeight(0); win.style.translate = ""; save(HEIGHT_KEY, "0"); });
    win.appendChild(h);
  });

  /* Граница между кодом и панелью «Проверка»: на широком экране тянется влево-вправо, на узком вверх-вниз */
  (function () {
    const panel = $("lint"), h = document.createElement("div");
    h.className = "lint__size";
    h.title = "Потяните, чтобы изменить размер панели";
    const stacked = () => getComputedStyle(panel.parentNode).flexDirection.startsWith("column");
    const dir = () => getComputedStyle(panel.parentNode).flexDirection.endsWith("reverse") ? -1 : 1;
    function setSize(key, v) {
      if (v > 0) win.style.setProperty("--" + key, v + "px"); else win.style.removeProperty("--" + key);
    }
    ["lint-w", "lint-h"].forEach((k) => setSize(k, +load("fe:" + k) || 0));
    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const col = stacked(), key = col ? "lint-h" : "lint-w", sign = dir();
      const from = col ? e.clientY : e.clientX;
      const r = panel.getBoundingClientRect(), box = panel.parentNode.getBoundingClientRect();
      const start = col ? r.height : r.width, max = (col ? box.height : box.width) - (col ? 90 : 220);
      let size = start;
      h.setPointerCapture(e.pointerId);
      const move = (ev) => {
        size = Math.round(Math.max(col ? 90 : 200, Math.min(start + sign * (from - (col ? ev.clientY : ev.clientX)), max)));
        setSize(key, size);
      };
      const up = () => {
        h.removeEventListener("pointermove", move);
        h.removeEventListener("lostpointercapture", up);
        save("fe:" + key, String(Math.round(size)));
      };
      h.addEventListener("pointermove", move);
      h.addEventListener("lostpointercapture", up);
    });
    h.addEventListener("dblclick", () => {
      const key = stacked() ? "lint-h" : "lint-w";
      setSize(key, 0); save("fe:" + key, "0");
    });
    panel.appendChild(h);
  })();

  /* Кнопка расположения панели: сверху, снизу, слева, справа */
  (function () {
    const SIDES = { top: ["Сверху", "M3 3h18v7H3z"], bottom: ["Снизу", "M3 14h18v7H3z"], left: ["Слева", "M3 3h7v18H3z"], right: ["Справа", "M14 3h7v18h-7z"] };
    const icon = (s) => '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="' + SIDES[s][1] + '" fill="currentColor"/></svg>';
    const btn = document.createElement("button"), menu = document.createElement("div");
    btn.type = "button"; btn.className = "link-btn side-btn";
    btn.title = "Где показывать блоки проверки"; btn.setAttribute("aria-label", btn.title); btn.setAttribute("aria-expanded", "false");
    menu.className = "side-menu"; menu.hidden = true;
    menu.innerHTML = Object.keys(SIDES).map((s) => '<button type="button" class="btn btn--sm" data-side="' + s + '">' + icon(s) + "<span>" + SIDES[s][0] + "</span></button>").join("");
    const open = (on) => { menu.hidden = !on; btn.setAttribute("aria-expanded", on); };
    function apply(s) {
      if (!SIDES[s]) s = "right";
      win.dataset.side = s;
      btn.innerHTML = icon(s);
      menu.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.side === s));
    }
    apply(load("fe:side"));
    btn.addEventListener("click", () => open(menu.hidden));
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-side]");
      if (!b) return;
      apply(b.dataset.side); save("fe:side", b.dataset.side); setLintVisible(true); open(false);
    });
    document.addEventListener("pointerdown", (e) => { if (!menu.contains(e.target) && !btn.contains(e.target)) open(false); });
    win.querySelector(".win__status-actions").prepend(btn);
    win.appendChild(menu);
  })();

  /* Окно «Точно удалить?» */
  const ask = document.createElement("div");
  ask.className = "overlay ask";
  ask.hidden = true;
  ask.innerHTML = '<div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="askText"><h2 id="askText"></h2><div class="dlg__actions"><button class="btn" type="button" data-no>Нет</button><button class="btn btn--primary" type="button" data-yes>Да, удалить</button></div></div>';
  document.body.appendChild(ask);
  let onYes = null;
  function confirmDel(text, yes) {
    ask.querySelector("h2").textContent = text;
    onYes = yes;
    ask.hidden = false;
    ask.querySelector("[data-no]").focus();
  }
  ask.addEventListener("click", (e) => {
    if (e.target.closest("[data-yes]")) { ask.hidden = true; onYes(); }
    else if (e.target.closest("[data-no]") || e.target === ask) ask.hidden = true;
  });

  document.addEventListener("click", (e) => {
    if (e.target.closest(".restore")) { hidden.clear(); renderLint(); return; }
    const del = e.target.closest(".tile-del");
    if (!del) return;
    const box = del.closest(".box");
    const card = box.querySelector(".card");
    if (card) {
      const f = getFile(card.dataset.id);
      confirmDel("Точно удалить файл «" + f.name + "»? Вернуть его будет нельзя.", () => {
        state.files = state.files.filter((x) => x.id !== f.id);
        state.minimized = state.minimized.filter((x) => x !== f.id);
        persist(); renderCards($("search").value); renderDock(); toast("Файл удалён");
      });
    } else {
      const key = box.querySelector(".tile").dataset.key;
      const d = lint.groups[key][0];
      confirmDel("Удалить строку " + d.line + " из кода: «" + String(d.expect || "").trim().slice(0, 80) + "»?", () => {
        closeNote(key); applyFix(d, { del: true, text: "" });
      });
    }
  });

  const reset = document.createElement("button");
  reset.type = "button"; reset.className = "btn btn--sm"; reset.textContent = "Расставить плитки по местам";
  reset.addEventListener("click", () => {
    pos = {}; save(POS_KEY, "{}");
    document.querySelectorAll(".box, .win").forEach((el) => { el.style.translate = ""; el.style.zIndex = ""; });
  });
  document.querySelector(".foot__nav").appendChild(reset);

  function closeNote(key) {
    const w = notes.get(key);
    if (w) { w.remove(); notes.delete(key); }
  }
  // Esc: сначала подтверждение, потом верхнее окно описания, потом окно файла
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !srcOverlay.hidden || document.querySelector(".blk:not([hidden])") || (ask.hidden && !notes.size)) return;
    e.stopPropagation();
    if (!ask.hidden) { ask.hidden = true; return; }
    closeNote([...notes.keys()].sort((a, b) => notes.get(b).style.zIndex - notes.get(a).style.zIndex)[0]);
  }, true);

  function tileName(key, g) {
    if (key === "file") return "Общие настройки";
    const line = (g[0].expect || "").trim();
    return line.replace(/^#\s*/, "").split(/[\s=]+/)[0] || "Строка " + g[0].line;
  }
  function fillNote(key) {
    const g = lint.groups && lint.groups[key], note = notes.get(key);
    if (!note) return;
    if (!g) { closeNote(key); return; }
    note.querySelector("h3").textContent = tileName(key, g);
    const label = { error: "Ошибка", warning: "Предупреждение", info: "Можно улучшить" };
    note.querySelector(".note-win__body").innerHTML = g.map((d, i) =>
      `<section class="note-item diag--${d.severity}"><h4>${label[d.severity]}</h4><p>${esc(d.message)}</p>${d.about ? `<p class="note-about">${esc(d.about)}</p>` : ""}` +
      (d.fix || []).map((o, k) => `<div class="fix">${o.value != null ? `<input class="fix__val" value="${esc(String(o.value)).replace(/"/g, "&quot;")}" aria-label="Значение">` : ""}${o.gen === "port" ? `<button class="btn btn--sm fix__gen" type="button">Сгенерировать</button>` : ""}<button class="btn btn--sm fix__btn" type="button" data-i="${i}" data-k="${k}">${esc(String(o.label))}</button>${o.note ? `<small class="fix__note">${esc(String(o.note))}</small>` : ""}</div>`).join("") +
      "</section>").join("");
  }
  /* Фрагменты кода ядра, отвечающие за плитку: по имени настройки и кодам замечаний */
  function coreParts(src, name, rules) {
    const lines = src.split("\n"), parts = [];
    const q = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const def = new RegExp("^\\s*[\"']?" + q + "[\"']?\\s*:|\\[\\s*[\"']" + q + "[\"']|(===|case)\\s*[\"']" + q + "[\"']", "i");
    const depth = (l) => {
      const c = l.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/(?:\\.|\[[^\]]*\]|[^\/\\\n])+\/[a-z]*|\/\/.*$/g, "");
      return (c.match(/[([{]/g) || []).length - (c.match(/[)\]}]/g) || []).length;
    };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.length > 400 || !(def.test(l) || rules.some((r) => l.includes('"' + r + '"') || l.includes("'" + r + "'")))) continue;
      let j = i, d = depth(l);
      while (d > 0 && j - i < 30 && j + 1 < lines.length) d += depth(lines[++j]);
      parts.push({ start: i, count: j - i + 1, text: lines.slice(i, j + 1).join("\n") });
      i = j;
    }
    return parts;
  }
  /* «Править»: открывает редактор кода ядра на том месте, которое отвечает за плитку */
  function bindCoreEdit(w, key) {
    w.querySelector(".note-edit__btn").addEventListener("click", () => {
      const g = lint.groups[key], f = getFile(state.openId), k = f ? coreFor(f) : "";
      if (!g || !cores[k]) { toast("Для этого файла нет ядра"); return; }
      const rules = g.map((d) => d.rule).filter((r) => r && r !== "ssh/setting");
      const src = cores[k].src.replace(/\r\n?/g, "\n");
      const name = tileName(key, g), parts = coreParts(src, name, rules);
      if (!parts.length) { toast("В коде ядра не найден блок для этой плитки"); return; }
      openSrc(k);
      srcArea.value = parts.map((p) => "// ─── строка " + (p.start + 1) + " ───\n" + p.text).join("\n");
      srcPart = { src: src, parts: parts, text: srcArea.value };
      $("srcTitle").textContent = cores[k].name + " · " + name;
      drawSrc();
    });
  }
  /* Вставляет отредактированные блоки обратно в ядро; null, если разделители изменены */
  function joinParts(part, value) {
    const chunks = [];
    value.split("\n").forEach((l) => {
      if (/^\/\/ ─── строка \d+ ───$/.test(l)) chunks.push([]);
      else if (chunks.length) chunks[chunks.length - 1].push(l);
    });
    if (chunks.length !== part.parts.length) return null;
    const lines = part.src.split("\n");
    for (let i = chunks.length - 1; i >= 0; i--) lines.splice(part.parts[i].start, part.parts[i].count, ...chunks[i]);
    return lines.join("\n");
  }
  function openNote(key) {
    let w = notes.get(key);
    if (!w) {
      w = document.createElement("section");
      w.className = "note-win";
      w.dataset.key = key;
      w.setAttribute("role", "dialog");
      w.innerHTML = '<header class="note-win__bar"><span class="lights"><button class="light light--close" type="button" aria-label="Закрыть описание"></button><button class="light light--min" type="button" aria-label="Свернуть"></button><button class="light light--zoom" type="button" aria-label="Развернуть"></button></span><button class="btn btn--sm note-edit__btn" type="button">Править</button><h3></h3></header><div class="note-win__body"></div>';
      // каждое новое окно чуть смещено, чтобы прежние оставались видны
      const n = notes.size % 6;
      w.style.left = "max(12px, calc(50% - " + (260 - n * 36) + "px))";
      w.style.top = (40 + n * 30) + "px";
      w.querySelector(".light--close").addEventListener("click", () => closeNote(key));
      w.querySelector(".light--min").addEventListener("click", () => { w.classList.remove("is-zoom"); w.classList.toggle("is-min"); });
      w.querySelector(".light--zoom").addEventListener("click", () => { w.classList.remove("is-min"); w.classList.toggle("is-zoom"); });
      w.querySelector(".note-win__body").addEventListener("click", noteClick);
      bindCoreEdit(w, key);
      overlay.appendChild(w);
      notes.set(key, w);
      fillNote(key);
    }
    raise(w);
  }
  /* Применить предложенное исправление. {v} в fix.text заменяется значением из поля. */
  function applyFix(d, o, input) {
    const lines = editor.value.split("\n");
    const i = d.line - 1;
    if (lines[i] !== d.expect) { runLint(); toast("Строка изменилась, проверяю заново"); return; }
    let text = o.text;
    if (input) {
      const v = input.value.trim();
      if (!v || (o.type === "port" && !(/^\d+$/.test(v) && +v >= 1 && +v <= 65535))) {
        toast(o.type === "port" ? "Порт — число от 1 до 65535" : "Введите значение"); return;
      }
      text = text.split("{v}").join(v);
    }
    const indent = lines[i].match(/^\s*/)[0];
    if (o.del) lines.splice(i, 1);
    else if (o.insert) lines.splice(i, 0, text);
    else if (o.move) {
      const line = lines.splice(i, 1)[0].trim();
      const m = lines.findIndex((l) => /^\s*Match\s/i.test(l));
      lines.splice(m < 0 ? 0 : m, 0, line);
    } else lines[i] = indent + text;
    const out = lines.join("\n"), top = editor.scrollTop;
    editor.focus();
    editor.select();
    // execCommand сохраняет отмену по Ctrl+Z
    if (!document.execCommand("insertText", false, out)) {
      editor.value = out;
      editor.dispatchEvent(new Event("input"));
    }
    editor.scrollTop = top;
    syncScroll();
    runLint();
    toast("Изменено в строке " + d.line + ". Отменить: Ctrl+Z");
  }

  $("lintList").addEventListener("click", (e) => {
    if (e.target.closest(".tile-del")) return;
    const own = e.target.closest(".act-open");
    const b = own ? own.closest(".box").querySelector(".tile") : e.target.closest(".tile");
    if (!b) return;
    const d = lint.groups[b.dataset.key][0];
    const lines = editor.value.split("\n");
    const start = lines.slice(0, d.line - 1).reduce((n, l) => n + l.length + 1, 0);
    editor.setSelectionRange(start, start + lines[d.line - 1].length);
    editor.scrollTop = Math.max(0, (d.line - 3) * 21.45);
    syncScroll();
    openNote(b.dataset.key);
  });
  function noteClick(e) {
    const gen = e.target.closest(".fix__gen");
    if (gen) {
      // случайный порт 20000–32767
      gen.parentNode.querySelector(".fix__val").value = 20000 + crypto.getRandomValues(new Uint32Array(1))[0] % 12768;
      return;
    }
    const fb = e.target.closest(".fix__btn");
    if (!fb) return;
    const d = lint.groups[e.currentTarget.parentNode.dataset.key][+fb.dataset.i];
    applyFix(d, d.fix[+fb.dataset.k], fb.parentNode.querySelector(".fix__val"));
  }
  document.querySelector(".lint__filters").addEventListener("click", (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    lint.filter[c.dataset.sev] = !lint.filter[c.dataset.sev];
    c.setAttribute("aria-pressed", lint.filter[c.dataset.sev]);
    renderLint();
  });
  $("lintEmpty").addEventListener("click", (e) => { if (e.target.id === "lintDemoOn") { lint.demo = true; runLint(); } });
  $("lintDemoOff").addEventListener("click", () => { lint.demo = false; runLint(); });

  /* ---- Загрузка файла ядра ----
     Файл — обычный .js. Он должен вызвать FileLint.register(function (ctx) { … })
     (или объявить window.FileLintCore = function (ctx) { … }). Файл запоминается в браузере. */
  /* Ядра по расширениям: { "conf": { name, src }, "*": … — для всех остальных }. */
  const CORE_KEY = "fe:cores";
  let cores = {};
  try { cores = JSON.parse(load(CORE_KEY)) || {}; } catch (e) { cores = {}; }
  if (!load(CORE_KEY)) {                       // перенос старого единственного ядра
    try { const o = JSON.parse(load("fe:core")); if (o && o.src) cores["*"] = o; } catch (e) { /* нет */ }
  }
  // раньше расширение хранилось без точки: один раз добавляем точку известным расширениям
  if (!load("fe:cores-dot")) {
    "md markdown conf cfg env yaml yml json cron js mjs ts sh py txt html css xml ini toml service log sql php go rs".split(" ").forEach((k) => {
      if (cores[k] && !cores["." + k]) { cores["." + k] = cores[k]; delete cores[k]; }
    });
    if (save(CORE_KEY, JSON.stringify(cores))) save("fe:cores-dot", "1");
  }
  const compiled = new Map();                  // расширение или имя → подключённое ядро
  let compiling = false;

  /* Какое ядро подходит файлу: имя → путь по маске → имя по маске → расширение → первая строка → * */
  function coreFor(f) {
    const name = String(f.name).trim().toLowerCase();
    const path = String(f.path || "").trim().toLowerCase();
    const keys = Object.keys(cores);
    const like = (mask, s) => new RegExp("^" + mask.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$").test(s);
    const masks = keys.filter((k) => k !== "*" && k.indexOf("#!") !== 0 && k.includes("*")).sort((a, b) => b.length - a.length);
    const full = path && (path.split("/").pop() === name ? path : path.replace(/\/$/, "") + "/" + name);
    const exts = keys.filter((k) => k[0] === "." && !k.includes("*")).sort((a, b) => b.length - a.length);
    const first = String(f.text || "").split("\n")[0].toLowerCase();
    return keys.find((k) => k === name) ||
      keys.find((k) => k === full) ||
      masks.find((k) => k.includes("/") && full && like(k, full)) ||
      masks.find((k) => !k.includes("/") && like(k, name)) ||
      exts.find((k) => name.endsWith(k)) ||
      keys.find((k) => k.indexOf("#!") === 0 && first.indexOf("#!") === 0 && first.includes(k.slice(2))) ||
      "*";
  }

  function compileCore(src, name) {
    lint.cores = []; lint.detectors = []; lint.uis = [];
    delete window.FileLintCore; delete window.FileLintFix;
    let err = null;
    const onErr = (e) => { err = e.message || "ошибка в файле"; e.preventDefault(); };
    window.addEventListener("error", onErr);
    compiling = true;
    const sc = document.createElement("script");
    // обёртка не даёт константам разных ядер конфликтовать
    sc.textContent = "(function(){\n" + src + "\n;if(typeof FileLintCore===\"function\")window.FileLintCore=FileLintCore;\n})();\n//# sourceURL=" + encodeURIComponent(name);
    document.head.appendChild(sc);
    sc.remove();
    compiling = false;
    window.removeEventListener("error", onErr);
    if (!err && !lint.cores.length && typeof window.FileLintCore === "function") lint.cores.push(window.FileLintCore);
    if (!err && !lint.cores.length && !lint.detectors.length && !lint.uis.length) err = "файл не вызвал FileLint.register(...)";
    return { err: err, cores: lint.cores, detectors: lint.detectors, uis: lint.uis, fix: window.FileLintFix };
  }

  /* Включает ядро, назначенное расширению открытого файла */
  function useCore() {
    const f = getFile(state.openId);
    const key = f ? coreFor(f) : "*";
    const c = cores[key];
    if (c && !compiled.has(key)) compiled.set(key, compileCore(c.src, c.name));
    const m = c && compiled.get(key);
    const ok = m && !m.err;
    lint.cores = ok ? m.cores : []; lint.detectors = ok ? m.detectors : [];
    lint.uis = ok ? m.uis : [];
    window.FileLintFix = ok ? m.fix : undefined;
  }

  /* ---- Оформление окна от ядра: FileLint.ui(объект | function(ctx)) ---- */
  function renderUi() {
    const f = getFile(state.openId);
    const bar = $("coreBar"), note = $("coreNote"), box = $("coreGrid"), wrap = editor.parentNode;
    wrap.querySelectorAll(".ruler").forEach((n) => n.remove());
    bar.textContent = ""; note.textContent = ""; box.textContent = "";
    const api = {
      get text() { return editor.value; },
      name: f ? f.name : "", path: f ? f.path || "" : "",
      setText: (t) => { editor.value = String(t); editor.dispatchEvent(new Event("input", { bubbles: true })); },
      insert: (t) => { editor.setRangeText(String(t), editor.selectionStart, editor.selectionEnd, "end"); api.setText(editor.value); editor.focus(); },
      toast: (m) => toast(String(m))
    };
    let article = false, read = false, hideLint = false, seen = false;
    const blocks = {}, groups = {};
    const el = (tag, text, parent) => { const n = document.createElement(tag); n.textContent = text; parent.appendChild(n); return n; };
    const safe = (fn) => { try { fn(); } catch (e) { toast("Ошибка в ядре: " + e.message); } };
    (f ? lint.uis : []).forEach((u) => safe(() => {
      const c = (typeof u === "function" ? u({ text: api.text, name: api.name, path: api.path }) : u) || {};
      seen = true;
      if (c.article) article = true;
      Object.assign(blocks, c.blocks);
      if (c.read) read = true;
      if (c.hideLint) hideLint = true;
      if (c.note) el("span", c.note + " ", note);
      (c.buttons || []).forEach((b) => {
        let host = bar;
        if (b.group) {
          host = groups[b.group];
          if (!host) {
            host = groups[b.group] = el("span", "", bar);
            host.style.cssText = "display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px;padding:2px 8px 2px 0;border-right:1px solid #8886";
            el("small", b.group + ":", host).style.opacity = ".7";
          }
        }
        const n = el("button", b.label, host);
        n.type = "button"; n.className = "btn btn--sm"; n.title = b.title || "";
        n.onclick = () => safe(() => b.run(api));
      });
      const cs = getComputedStyle(editor), pen = document.createElement("canvas").getContext("2d");
      pen.font = cs.fontSize + " " + cs.fontFamily;
      (c.rulers || []).forEach((col) => {
        const r = el("i", "", wrap);
        r.className = "ruler";
        r.dataset.x = parseFloat(cs.paddingLeft) + col * (pen.measureText("0").width || parseFloat(cs.fontSize) * 0.6);
      });
      if (c.table) {
        const det = el("details", "", box); det.open = tableOpen;
        det.ontoggle = () => { tableOpen = det.open; };
        el("summary", c.table.title || "Таблица", det);
        const t = el("table", "", det);
        [c.table.head || []].concat(c.table.rows || []).forEach((row, i) => {
          const tr = el("tr", "", t);
          row.forEach((v) => el(i ? "td" : "th", String(v), tr));
        });
      }
    }));
    bar.hidden = !bar.childNodes.length; note.hidden = !note.textContent; box.hidden = !box.childNodes.length;
    moveRulers();
    mdAllowed = article;
    mdBlocks = blocks;
    if (f && seen && autoView) {
      autoView = false;
      if (article && read && editor.value.trim()) mdRead = true;   // пустой файл оставляем в «Коде»
      if (hideLint) { win.classList.add("is-nolint"); $("btnLint").setAttribute("aria-pressed", false); }
    }
    if (f) applyMd(f);
  }
  let tableOpen = true;
  function moveRulers() {
    editor.parentNode.querySelectorAll(".ruler").forEach((r) => { r.style.left = r.dataset.x - editor.scrollLeft + "px"; });
  }
  editor.addEventListener("scroll", moveRulers);

  /* ---- Окно «Ядра» ---- */
  const coresOverlay = $("coresOverlay"), coresWin = $("coresWin");

  /* Подпись в таблице: с точкой — расширение, без точки — расширения нет */
  function kindLabel(k) {
    if (k === "*") return "все остальные";
    if (k.indexOf("#!") === 0) return esc(k) + " — первая строка";
    if (k.includes("*")) return esc(k) + " — маска";
    if (k.includes("/")) return esc(k) + " — путь";
    if (k[0] === ".") return esc(k.slice(1)) + " — расширение файла";
    return esc(k) + " — расширение файла отсутствует";
  }

  function renderCore() {
    const keys = Object.keys(cores).sort();
    $("coreName").textContent = keys.length ? "подключено: " + keys.length : "";
    $("coreRows").innerHTML = keys.map((k) =>
      `<tr><td><b>${esc(cores[k].name)}</b><small>${cores[k].files ? "Файлов: " + cores[k].files.length : "Один файл"}</small></td><td><span class="cores__rule">${esc(k === "*" ? "все остальные" : k)}</span></td>` +
      `<td><button class="link-btn" type="button" data-act="files" data-ext="${esc(k).replace(/"/g, "&quot;")}">Файлы</button> <button class="link-btn" type="button" data-act="view" data-ext="${esc(k).replace(/"/g, "&quot;")}">Просмотреть</button> <button class="link-btn" type="button" data-act="edit" data-ext="${esc(k).replace(/"/g, "&quot;")}">Изменить</button> <button class="link-btn link-btn--danger" type="button" data-ext="${esc(k).replace(/"/g, "&quot;")}">Убрать</button></td></tr>`
    ).join("") || '<tr class="is-empty"><td colspan="3">Ядер пока нет</td></tr>';
  }

  function saveCores() {
    if (!save(CORE_KEY, JSON.stringify(cores))) toast("Не удалось сохранить ядра: память браузера заполнена");
    renderCore();
    if (state.openId) { runLint(); renderLint(); refreshKind(); }
  }
  const coreError = (t) => { $("coreErr").hidden = !t; $("coreErr").textContent = t || ""; };
  const openCores = () => { coreError(""); renderCore(); coresWin.classList.remove("is-min"); coresOverlay.hidden = false; coresWin.focus(); };
  const closeCores = () => { coresOverlay.hidden = true; $("coreBtn").focus(); };

  $("coreBtn").addEventListener("click", openCores);
  $("coresClose").addEventListener("click", closeCores);
  $("coresMin").addEventListener("click", () => coresWin.classList.toggle("is-min"));
  $("coresZoom").addEventListener("click", () => { coresWin.classList.remove("is-min"); coresWin.classList.toggle("is-zoom"); });
  $("coreRows").addEventListener("click", (e) => {
    const k = e.target.dataset.ext;
    if (k === undefined) return;
    if (e.target.dataset.act === "files") return openCreate(k);
    if (e.target.dataset.act === "view") return openSrc(k);
    if (e.target.dataset.act === "edit") return openRule(k);
    delete cores[k]; compiled.delete(k); saveCores();
  });
  /* ---- Загрузка нескольких ядер: перетаскивание и список ---- */
  const batchOverlay = $("batchOverlay"), drop = $("batchDrop"), batchList = $("batchList");
  
  const normRule = (v) => v.trim().toLowerCase().replace(/^\*(?=\.[^*\/]+$)/, "");
  /* ---- Всё о файле ядра: описание, правила, проверки. Порядок: комментарий → имя файла → код ---- */
  const BY_NAME = [["md|markdown", ".md"], ["cron|crontab", "crontab"], ["json|xray", ".json"], ["sshd?", "sshd_config"], ["nginx", "nginx.conf"], ["env", ".env"], ["ya?ml|compose", ".yml, .yaml"], ["hosts", "hosts"], ["docker|dockerfile", "Dockerfile*"]];
  const BY_CODE = [[/["']md\//, ".md"], [/["']cron\//, "crontab"], [/["']json\/|JSON\.parse\(\s*(ctx\.)?text/, ".json"], [/PermitRootLogin/i, "sshd_config"], [/["']nginx\//, "nginx.conf"], [/["']env\//, ".env"], [/["']ya?ml\//, ".yml, .yaml"]];
  function inspect(name, src) {
    const head = (src.match(/^\s*\/\*([\s\S]*?)\*\//) || src.match(/^\s*\/\/(.*)/) || [])[1] || "";
    const tag = (k) => ((head.match(new RegExp("@" + k + "[ \\t]+(.+)")) || [])[1] || "").trim();
    let rule = tag("rules") || (head.match(/(?:правилу|укажите:)\s+([^\s,;()»]+)/i) || [])[1] || "", how = "по комментарию в файле";
    rule = rule.replace(/\.$/, "");
    if (!rule) {
      const base = name.toLowerCase().replace(/\.(m?js|txt)$/, "");
      rule = BY_NAME.filter((x) => new RegExp("(^|[-_. ])(" + x[0] + ")($|[-_. ])").test(base)).map((x) => x[1]).join(", ");
      how = "по названию файла";
    }
    if (!rule) {
      const hit = BY_CODE.filter((x) => x[0].test(src)).map((x) => x[1]);
      rule = hit.length > 2 ? "*" : hit.join(", ");
      how = hit.length ? "по содержимому кода" : "не определено, впишите вручную";
    }
    const first = head.trim().split("\n")[0].replace(/^[\s*]+/, "");
    const checks = Array.from(new Set(Array.from(src.matchAll(/["'`]([a-z][\w-]*\/[\w-]+)["'`]/g), (m) => m[1])))
      .filter((x) => !/^(text|application|image)\//.test(x));
    return { rule: rule, how: how, checks: checks,
      desc: (tag("desc") || first.replace(/^\S+\.m?js\s*[—-]\s*/, "").split(/\.\s/)[0]).slice(0, 120),
      size: src.split("\n").length + " строк, " + (new Blob([src]).size / 1024).toFixed(1) + " КБ" };
  }
  const splitRules = (v) => Array.from(new Set(v.split(",").map(normRule).filter(Boolean)));
  const ruleText = (k) => k === "*" ? "все файлы без своего ядра" : k.indexOf("#!") === 0 ? "скрипты " + k : /[*\/]/.test(k) ? "по маске " + k : k[0] === "." ? "файлы " + k : "файл " + k + " (без расширения или точное имя)";
  const checksText = (c) => c.length ? "Коды замечаний (" + c.length + "): " + c.join(", ") : "Коды замечаний в тексте не найдены";
  /* ---- Создание ядра из нескольких файлов ---- */
  let files = [];     // файлы создаваемого ядра
  let editing = [];   // правила изменяемого ядра
  const sorted = () => files.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  /* Пробная сборка. Сначала как части одной программы, при ошибке — каждый файл отдельно */
  function build(name) {
    const list = sorted().map((f) => f.src);
    const whole = list.join("\n"), apart = list.map((s) => ";(function(){\n" + s + "\n})();").join("\n");
    let src = whole, m = compileCore(src, name);
    if (m.err) { const m2 = compileCore(apart, name); if (!m2.err) { src = apart; m = m2; } }
    useCore();
    return { src: src, m: m };
  }
  function drawFiles() {
    batchList.innerHTML = sorted().map((f) => {
      const x = inspect(f.name, f.src);
      return `<li><b>${esc(f.name)} · ${x.size}</b><button class="link-btn link-btn--danger" type="button" data-name="${attr(f.name)}">Убрать</button><p>${esc(x.desc)}</p></li>`;
    }).join("");
    let text = "Добавьте файлы ядра";
    let ok = false;
    if (files.length) {
      const t = build("check.js");
      ok = !t.m.err;
      const can = [t.m.cores.length && "проверка", t.m.uis.length && "кнопки и оформление", t.m.detectors.length && "определение типа"].filter(Boolean).join(", ");
      text = ok ? "Файлов: " + files.length + ". Умеет: " + can : "Ошибка: " + t.m.err + ". Проверьте, все ли файлы добавлены";
    }
    const rules = splitRules($("newCoreRule").value);
    const taken = rules.filter((k) => cores[k] && !editing.includes(k));
    if (taken.length) text += ". Заменит ядро для: " + taken.join(", ");
    $("batchInfo").textContent = text + (rules.length ? ". Будет проверять: " + rules.map(ruleText).join("; ") : "");
    $("batchOk").disabled = !ok || !rules.length || !$("newCoreName").value.trim();
  }
  function addFiles(list) {
    Array.from(list).forEach((file) => {
      const r = new FileReader();
      r.onload = () => {
        const src = String(r.result);
        if (/require\(["']fs["']\)/.test(src)) { toast(file.name + " — программа для компьютера, а не ядро. Пропущен"); return; }
        files = files.filter((f) => f.name !== file.name).concat({ name: file.name, src: src });
        if (!$("newCoreRule").value) $("newCoreRule").value = inspect(file.name, src).rule;
        drawFiles();
      };
      r.onerror = () => toast("Не удалось прочитать файл " + file.name);
      r.readAsText(file);
    });
  }
  function openCreate(key) {
    const c = key ? cores[key] : null;
    editing = c ? Object.keys(cores).filter((k) => cores[k].name === c.name && cores[k].src === c.src) : [];
    files = c ? (c.files || [{ name: c.name, src: c.src }]).slice() : [];
    $("batchTitle").textContent = c ? "Файлы ядра" : "Новое ядро";
    $("newCoreName").value = c ? c.name : "";
    $("newCoreRule").value = editing.join(", ");
    $("batchOk").textContent = c ? "Сохранить" : "Создать";
    coreError(""); drawFiles(); batchOverlay.hidden = false; $("newCoreName").focus();
  }
  const closeBatch = () => { batchOverlay.hidden = true; files = []; };
  $("coreAdd").addEventListener("click", () => openCreate());
  $("batchCancel").addEventListener("click", closeBatch);
  drop.addEventListener("click", () => $("batchFile").click());
  $("batchFile").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
  batchOverlay.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
  batchOverlay.addEventListener("dragleave", (e) => { if (!batchOverlay.contains(e.relatedTarget)) drop.classList.remove("is-over"); });
  batchOverlay.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); addFiles(e.dataTransfer.files); });
  $("newCoreName").addEventListener("input", drawFiles);
  $("newCoreRule").addEventListener("input", drawFiles);
  batchList.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    files = files.filter((f) => f.name !== b.dataset.name);
    drawFiles();
  });
  $("batchOk").addEventListener("click", () => {
    const name = $("newCoreName").value.trim(), t = build(name);
    if (t.m.err) return drawFiles();
    editing.forEach((k) => { delete cores[k]; compiled.delete(k); });
    splitRules($("newCoreRule").value).forEach((key) => {
      cores[key] = { name: name, src: t.src, desc: "Файлов: " + files.length + " (" + sorted().map((f) => f.name).join(", ") + ")", files: sorted() };
      compiled.delete(key);
    });
    closeBatch(); useCore(); saveCores();
    toast("Ядро «" + name + "» подключено");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || batchOverlay.hidden) return;
    e.stopImmediatePropagation();
    closeBatch();
  }, true);

  /* ---- Ядра: изменить назначение и название, просмотреть и править код ---- */
  const ruleOverlay = $("ruleOverlay"), srcOverlay = $("srcOverlay"), srcWin = $("srcWin"), srcArea = $("srcArea");
  let ruleOld = null, srcKey = null, srcWarned = false, srcPart = null;

  function openRule(k) {
    ruleOld = k;
    const type = k === "*" || /[*\/]/.test(k) || k.indexOf("#!") === 0 ? "other" : k[0] === "." ? "ext" : "name";
    $("ruleName").value = cores[k].name;
    $("ruleType").value = type;
    $("ruleKey").value = type === "ext" ? k.slice(1) : k;
    ruleOverlay.hidden = false;
    $("ruleKey").focus();
  }
  $("ruleCancel").addEventListener("click", () => { ruleOverlay.hidden = true; });
  $("ruleForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const type = $("ruleType").value, name = $("ruleName").value.trim();
    let key = $("ruleKey").value.trim().toLowerCase();
    if (type === "ext") { key = key.replace(/^\*?\./, ""); if (key) key = "." + key; }
    if (type === "name") key = key.replace(/^\.+/, "");
    if (!key || !name) { toast("Заполните название и значение"); return; }
    if (key !== ruleOld && cores[key]) { toast("Для этого правила ядро уже назначено"); return; }
    const c = { name: name, src: cores[ruleOld].src, desc: cores[ruleOld].desc, files: cores[ruleOld].files };
    delete cores[ruleOld]; compiled.delete(ruleOld);
    cores[key] = c; compiled.delete(key);
    ruleOverlay.hidden = true;
    saveCores();
  });

  function drawSrc() {
    const n = srcArea.value.split("\n").length;
    $("srcGutter").textContent = Array.from({ length: n }, (_, i) => i + 1).join("\n") + "\n";
    $("srcHl").textContent = srcArea.value + "\n";
    $("srcInfo").textContent = n + " строк · " + srcArea.value.length + " симв.";
    syncSrc();
  }
  function syncSrc() {
    $("srcGutter").scrollTop = $("srcHl").scrollTop = srcArea.scrollTop;
    $("srcHl").scrollLeft = srcArea.scrollLeft;
  }
  function openSrc(k) {
    srcKey = k; srcWarned = false; srcPart = null;
    $("srcTitle").textContent = cores[k].name;
    $("srcErr").hidden = true;
    srcArea.value = cores[k].src;
    srcWin.classList.remove("is-min", "is-zoom");
    srcOverlay.hidden = false;
    drawSrc();
    srcArea.scrollTop = 0;
    syncSrc();
    srcWin.focus();
  }
  function closeSrc() {
    if (cores[srcKey] && srcArea.value !== (srcPart ? srcPart.text : cores[srcKey].src.replace(/\r\n?/g, "\n")) && !srcWarned) {
      srcWarned = true;
      toast("Изменения не сохранены. Закройте ещё раз, чтобы отменить их");
      return;
    }
    srcOverlay.hidden = true;
  }
  srcArea.addEventListener("input", () => { srcWarned = false; drawSrc(); });
  srcArea.addEventListener("scroll", syncSrc);
  srcArea.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    e.preventDefault();
    srcArea.setRangeText("    ", srcArea.selectionStart, srcArea.selectionEnd, "end");
    drawSrc();
  });
  $("srcSave").addEventListener("click", () => {
    const c = cores[srcKey];
    if (!c) return;
    if (srcPart && c.src.replace(/\r\n?/g, "\n") !== srcPart.src) { toast("Ядро изменилось, откройте блок заново"); return; }
    const next = srcPart ? joinParts(srcPart, srcArea.value) : srcArea.value;
    if (next === null) { toast("Не меняйте строки-разделители «// ─── строка»"); return; }
    const m = compileCore(next, c.name);
    $("srcErr").hidden = !m.err;
    if (m.err) { $("srcErr").textContent = "Не сохранено, ошибка в ядре: " + m.err; useCore(); return; }
    c.src = next;
    delete c.files;   // код правили целиком: отдельных файлов больше нет
    compiled.set(srcKey, m);
    if (srcPart) { srcPart = null; srcOverlay.hidden = true; }   // номера строк сдвинулись
    useCore(); saveCores();
    toast("Ядро сохранено");
  });
  $("srcCopy").addEventListener("click", () => {
    Promise.resolve().then(() => navigator.clipboard.writeText(srcArea.value))
      .then(() => toast("Скопировано"), () => { srcArea.select(); toast("Выделено, нажмите Ctrl+C"); });
  });
  $("srcClose").addEventListener("click", closeSrc);
  $("srcMin").addEventListener("click", () => srcWin.classList.toggle("is-min"));
  $("srcZoom").addEventListener("click", () => { srcWin.classList.remove("is-min"); srcWin.classList.toggle("is-zoom"); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!srcOverlay.hidden) closeSrc();
    else if (!ruleOverlay.hidden) ruleOverlay.hidden = true;
    else return;
    e.stopImmediatePropagation();
  }, true);

  /* ---- «Добавить блок»: выделили код → окно → «Править» → вставка. Код идёт в ядро, стили на сайт ---- */
  const CSS_KEY = "fe:css";
  let userCss = {};
  try { userCss = JSON.parse(load(CSS_KEY)) || {}; } catch (e) { userCss = {}; }
  const userStyle = document.createElement("style");
  document.head.appendChild(userStyle);
  const applyCss = () => { userStyle.textContent = Object.values(userCss).join("\n"); };
  applyCss();

  const addBtn = document.createElement("button");
  addBtn.type = "button"; addBtn.className = "btn btn--primary add-blk"; addBtn.textContent = "Добавить блок"; addBtn.hidden = true;
  editor.parentNode.appendChild(addBtn);
  const picked = () => editor.value.slice(editor.selectionStart, editor.selectionEnd);
  const checkSel = () => setTimeout(() => {
    const t = picked();
    addBtn.hidden = !t.trim() || t.length === editor.value.length;
    placeAdd();
  }, 0);
  /* ставим кнопку под концом выделения: позицию берём из слоя подсветки, где тот же текст */
  function placeAdd() {
    if (addBtn.hidden) return;
    let left = editor.selectionStart + picked().trimEnd().length;
    const walk = document.createTreeWalker(hl, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walk.nextNode()) && left > node.length) left -= node.length;
    if (!node) return;
    const range = document.createRange();
    range.setStart(node, left); range.collapse(true);
    const at = range.getBoundingClientRect(), box = addBtn.parentNode.getBoundingClientRect();
    // выделение прокрутили за край: кнопку не показываем
    addBtn.style.visibility = at.bottom < box.top || at.top > box.bottom ? "hidden" : "";
    const w = addBtn.offsetWidth, h = addBtn.offsetHeight;
    let top = at.bottom - box.top + 6;
    if (top + h > box.height) top = at.top - box.top - h - 6;   // внизу нет места: ставим над строкой
    addBtn.style.left = Math.max(4, Math.min(at.left - box.left + 8, box.width - w - 4)) + "px";
    addBtn.style.top = Math.max(4, Math.min(top, box.height - h - 4)) + "px";
  }
  editor.addEventListener("scroll", placeAdd);
  ["select", "pointerup", "keyup", "input", "blur"].forEach((n) => editor.addEventListener(n, checkSel));

  const blk = document.createElement("div");
  blk.className = "overlay ask blk";
  blk.hidden = true;
  blk.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="blkTitle"><h2 id="blkTitle"></h2>' +
    '<pre class="blk__code blk__view"></pre>' +
    '<label class="field blk__edit">Вставьте свой код: JavaScript уйдёт в ядро, CSS и &lt;style&gt; — на сайт<textarea rows="12" spellcheck="false" wrap="off"></textarea></label>' +
    '<p class="blk__err" role="alert"></p>' +
    '<div class="dlg__actions"><button class="btn" type="button" data-a="no">Отмена</button><button class="btn btn--primary blk__view" type="button" data-a="edit">Править</button><button class="btn btn--primary blk__edit" type="button" data-a="ok">Встроить</button></div></div>';
  document.body.appendChild(blk);
  const blkArea = blk.querySelector("textarea"), blkErr = blk.querySelector(".blk__err");
  let blkName = "";
  const blkStep = (edit) => {
    blk.querySelectorAll(".blk__view").forEach((e) => { e.hidden = edit; });
    blk.querySelectorAll(".blk__edit").forEach((e) => { e.hidden = !edit; });
  };
  const marks = () => ["// ─── блок: " + blkName + " ───", "// ─── конец блока: " + blkName + " ───"];
  /* ядро этого файла; если его нет, правило по имени файла */
  const blkKey = () => {
    const f = getFile(state.openId), k = coreFor(f);
    return cores[k] ? k : f.name.trim().toLowerCase();
  };
  const oldBlock = (src) => {
    const [a, b] = marks(), i = src.indexOf(a), j = src.indexOf(b);
    return i < 0 || j < i ? null : { start: i, end: j + b.length, code: src.slice(i + a.length, j).replace(/^\n;\(function \(\) \{\n|\n\}\)\(\);\n$/g, "") };
  };
  /* делим вставленное на код и стили */
  function splitPaste(text) {
    let css = "";
    let js = text.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (m, c) => { css += c.trim() + "\n"; return ""; })
      .replace(/<\/?script[^>]*>/gi, "").trim();
    // без тегов: «селектор { свойство: значение }» и никаких признаков JavaScript
    if (js && !/\b(function|const|let|var|return|FileLint)\b|=>/.test(js) && /^(\s*\/\*[\s\S]*?\*\/)*\s*[@.#:*\[a-z][^{}();=]*(\([^)]*\))?[^{}();=]*\{/i.test(js)) {
      css += js; js = "";
    }
    return { js: js, css: css.trim() };
  }
  addBtn.addEventListener("click", () => {
    const sel = picked();
    blkName = sel.trim().replace(/^#\s*/, "").split(/[\s=:{(]+/)[0].slice(0, 40) || "блок";
    blk.querySelector("h2").textContent = "Блок «" + blkName + "»";
    blk.querySelector("pre").textContent = sel;
    blkErr.textContent = "";
    blkStep(false);
    addBtn.hidden = true;
    blk.hidden = false;
    blk.querySelector('[data-a="edit"]').focus();
  });
  blk.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]");
    if (!b) return;
    if (b.dataset.a === "no") { blk.hidden = true; return; }
    const key = blkKey(), id = key + ":" + blkName;
    const src = cores[key] ? cores[key].src.replace(/\r\n?/g, "\n") : "";
    const old = oldBlock(src);
    if (b.dataset.a === "edit") {
      blkArea.value = [old ? old.code : "", userCss[id] ? "<style>\n" + userCss[id] + "\n</style>" : ""].filter(Boolean).join("\n");
      blkStep(true);
      blkArea.focus();
      return;
    }
    const part = splitPaste(blkArea.value);
    const [a, z] = marks();
    const block = part.js ? a + "\n;(function () {\n" + part.js + "\n})();\n" + z : "";
    if (!part.js && !part.css && !old && !userCss[id]) { blkErr.textContent = "Вставьте код"; return; }
    if (part.js || old) {
      const next = old ? src.slice(0, old.start) + block + src.slice(old.end) : (src ? src + "\n" : "") + block;
      if (next.trim()) {
        const name = cores[key] ? cores[key].name : "Мои блоки";
        const m = compileCore(next, name);
        useCore();
        if (m.err) { blkErr.textContent = "Не встроено, ошибка в коде: " + m.err; return; }
        cores[key] = { name: name, src: next, desc: cores[key] ? cores[key].desc : "" };
        compiled.set(key, m);
      } else { delete cores[key]; compiled.delete(key); }
    }
    if (part.css) userCss[id] = part.css; else delete userCss[id];
    if (!save(CSS_KEY, JSON.stringify(userCss))) toast("Не удалось сохранить стили");
    applyCss();
    blk.hidden = true;
    useCore(); saveCores();
    toast([part.js && "код — в ядро", part.css && "стили — на сайт"].filter(Boolean).join(", ") || "Блок удалён");
  });
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || blk.hidden) return;
    e.stopImmediatePropagation();
    blk.hidden = true;
  }, true);

  /* Показать / скрыть панель (выбор запоминается) */
  function setLintVisible(on) {
    win.classList.toggle("is-nolint", !on);
    $("btnLint").setAttribute("aria-pressed", on);
    save("fe:lint", on ? "1" : "0");
  }
  $("btnLint").addEventListener("click", () => setLintVisible(win.classList.contains("is-nolint")));
  if (load("fe:lint") === "0") setLintVisible(false);
  renderLint();
  renderCore();


  /* ==========================================================================
     УЗЕЛ ЯДРА — СЮДА ВСТАВЛЯТЬ ВАШ КОД
     Шаблон (раскомментируйте и замените телом своей проверки):

     FileLint.register(function (ctx) {
       const out = [];
       // ... ваш разбор ctx.text ...
       // out.push({ line: 1, col: 1, severity: "error", message: "…", rule: "…" });
       return out;
     });
     ========================================================================== */



  /* ---- Резервная копия: скачать все файлы одним .json и вернуть обратно ---- */
  const SAFE_ID = /^[\w-]{1,40}$/;

  function exportAll() {
    if (!state.files.length) { toast("Файлов пока нет, копировать нечего"); return; }
    const data = {
      app: "uoviow-files", version: 1, exported: new Date().toISOString(),
      files: state.files.map((f) => ({ id: f.id, name: f.name, path: f.path, text: f.text, desc: f.desc || "" }))
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    // на опубликованной странице обычные ссылки-загрузки не работают: сохраняем через просмотрщик
    if (window.claude && window.claude.use) {
      window.claude.use("downloads").then((dl) => {
        if (!dl) { toast("Скачивание здесь недоступно"); return null; }
        return dl.save({ filename: "uoviow-backup-" + new Date().toISOString().slice(0, 10) + ".json", data: blob });
      }).catch(() => toast("Файл не сохранён"));
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "uoviow-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Скачано файлов: " + state.files.length);
  }

  function importAll(text) {
    let data = null;
    try { data = JSON.parse(text); } catch (e) { /* ниже скажем пользователю */ }
    const list = data && data.app === "uoviow-files" && Array.isArray(data.files) ? data.files : null;
    if (!list) { toast("Это не файл резервной копии Uoviow"); return; }

    let added = 0, updated = 0;
    list.forEach((f) => {
      if (!f || typeof f.name !== "string" || !f.name.trim()) return;
      const item = {
        id: typeof f.id === "string" && SAFE_ID.test(f.id) ? f.id : newId(),   // id попадает в HTML, поэтому проверяем
        name: f.name.slice(0, 60),
        path: typeof f.path === "string" ? f.path.slice(0, 200) : "",
        text: typeof f.text === "string" ? f.text : "",
        desc: typeof f.desc === "string" ? f.desc.slice(0, 200) : ""
      };
      const old = getFile(item.id);
      if (old) { old.name = item.name; old.path = item.path; old.text = item.text; old.desc = item.desc; updated++; }
      else { state.files.push(item); added++; }
    });
    persist();
    renderCards($("search").value);
    toast("Загружено: новых " + added + ", обновлено " + updated);
  }

  $("btnExport").addEventListener("click", exportAll);
  $("btnImport").addEventListener("click", () => $("importFile").click());
  $("importFile").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const r = new FileReader();
    r.onload = () => importAll(String(r.result));
    r.onerror = () => toast("Не удалось прочитать файл");
    r.readAsText(file);
  });


  /* ---- Тема, клавиатура, адрес #id, запуск ---- */
  $("themeBtn").addEventListener("click", () => {
    const root = document.documentElement;
    const dark = root.dataset.theme
      ? root.dataset.theme === "dark"
      : window.matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    save("fe:theme", root.dataset.theme);
  });
  const savedTheme = load("fe:theme");
  if (savedTheme === "light" || savedTheme === "dark") document.documentElement.dataset.theme = savedTheme;

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!coresOverlay.hidden) closeCores();
    else if (!newOverlay.hidden) closeNew();
    else if (!overlay.hidden) closeWindow();
  });

  function openFromHash() {
    const id = location.hash.replace("#", "");
    if (id && getFile(id)) { if (state.openId !== id) openFile(id); }
    else if (!id && state.openId) closeWindow();
  }
  window.addEventListener("hashchange", openFromHash);

  renderCards();
  renderDock();
  openFromHash();
})();
