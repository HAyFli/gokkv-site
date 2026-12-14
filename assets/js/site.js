/* ГОККВД — интерактивность статического сайта */
(function () {
  "use strict";

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };

  /* ---------- мобильное меню ---------- */
  var burger = $(".burger");
  var mobileMenu = $("#mobileMenu");
  function openMobile() {
    if (!mobileMenu) return;
    mobileMenu.hidden = false;
    burger.setAttribute("aria-expanded", "true");
    document.body.classList.add("menu-open");
  }
  function closeMobile() {
    if (!mobileMenu) return;
    mobileMenu.hidden = true;
    burger.setAttribute("aria-expanded", "false");
    document.body.classList.remove("menu-open");
  }
  if (burger && mobileMenu) {
    burger.addEventListener("click", function () {
      mobileMenu.hidden ? openMobile() : closeMobile();
    });
    $$("[data-close-mobile]").forEach(function (b) { b.addEventListener("click", closeMobile); });
    $$("#mobileMenu a").forEach(function (a) { a.addEventListener("click", closeMobile); });
  }

  /* ---------- версия для слабовидящих ----------
     Панель настроек (шрифт, контраст, изображения) создаётся в portal.js.
     Здесь оставлен только резервный режим на случай отключённого portal.js. */
  $$("[data-a11y]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (!window.GOKKV_PORTAL) document.documentElement.classList.toggle("a11y");
    });
  });

  /* ---------- тень шапки ---------- */
  var header = $("#siteHeader");
  function onScroll() {
    if (header) header.classList.toggle("is-scrolled", window.scrollY > 8);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- год ---------- */
  var yearEl = $("#year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ---------- табы ---------- */
  function initTabs(btnAttr, panelAttr) {
    var buttons = $$("[data-" + btnAttr + "]");
    var panels = $$("[data-" + panelAttr + "]");
    if (!buttons.length) return;
    function activate(key) {
      buttons.forEach(function (b) {
        var on = b.getAttribute("data-" + btnAttr) === key;
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      panels.forEach(function (p) {
        p.hidden = p.getAttribute("data-" + panelAttr) !== key;
      });
    }
    buttons.forEach(function (b) {
      b.addEventListener("click", function () { activate(b.getAttribute("data-" + btnAttr)); });
    });
    window["activate_" + btnAttr.replace(/-/g, "_")] = activate;
  }
  initTabs("price-tab", "price-panel");
  initTabs("ptab", "ppanel");
  initTabs("pubtab", "pubpanel");

  /* ссылки, открывающие конкретную вкладку прейскуранта */
  $$("[data-open-tab]").forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      if (typeof window.activate_price_tab === "function") window.activate_price_tab(a.getAttribute("data-open-tab"));
      var target = document.getElementById("prices");
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  /* если в адресе якорь внутри скрытой вкладки — открыть её */
  function revealHashTab() {
    var hash = location.hash.replace("#", "");
    if (!hash) return;
    var el = document.getElementById(hash);
    if (!el) return;
    var panel = el.closest("[data-ppanel]");
    if (panel) {
      var key = panel.getAttribute("data-ppanel");
      var btn = $('[data-ptab="' + key + '"]');
      if (btn) btn.click();
    }
    var ppanel = el.closest("[data-pubpanel]");
    if (ppanel) {
      var pkey = ppanel.getAttribute("data-pubpanel");
      var pbtn = $('[data-pubtab="' + pkey + '"]');
      if (pbtn) pbtn.click();
    }
    var pricePanel = el.closest("[data-price-panel]");
    if (pricePanel) {
      var prkey = pricePanel.getAttribute("data-price-panel");
      var prbtn = $('[data-price-tab="' + prkey + '"]');
      if (prbtn) prbtn.click();
    }
    setTimeout(function () { el.scrollIntoView({ block: "start" }); }, 60);
  }
  window.addEventListener("hashchange", revealHashTab);
  revealHashTab();

  /* ---------- коллекции: поиск, год, сортировка, пагинация ---------- */
  function initCollection(root) {
    var items = $$(".js-item", root);
    if (!items.length) return;
    var per = parseInt(root.getAttribute("data-per-page") || "12", 10);
    var section = root.closest("section") || document;
    var toolbar = $("[data-toolbar]", section);
    var search = toolbar ? $("[data-search]", toolbar) : null;
    var yearSel = toolbar ? $("[data-year]", toolbar) : null;
    var typeSel = toolbar ? $("[data-type]", toolbar) : null;
    if (yearSel && items.some(function (el) { return el.getAttribute("data-year") === "none"; })) {
      var opt = document.createElement("option");
      opt.value = "none";
      opt.textContent = "Без даты";
      yearSel.appendChild(opt);
    }
    var sortBtns = toolbar ? $$("[data-sort]", toolbar) : [];
    var chips = toolbar ? $$("[data-chips] .chip", toolbar) : [];
    var note = toolbar ? $("[data-result]", toolbar) : null;
    var pager = $("[data-pagination]", section);
    var loadMore = $("[data-load-more]", section);
    var empty = $("[data-empty]", section);
    var chipAttr = "";
    if (chips.length) {
      chipAttr = chips[0].hasAttribute("data-cat") ? "cat" : (chips[0].hasAttribute("data-tag") ? "tags" : "");
    }
    var state = { page: 1, sort: "desc", query: "", year: "", chip: "", type: "" };
    var total = items.length;

    function ts(el) {
      return parseInt(el.getAttribute("data-ts") || "0", 10);
    }
    function order(el) {
      return parseInt(el.getAttribute("data-order") || "0", 10);
    }
    function matches(el) {
      if (state.query) {
        var hay = ((el.getAttribute("data-title") || "") + " " + (el.getAttribute("data-num") || "")).toLowerCase();
        var tokens = state.query.replace(/№/g, " ").split(/\s+/).filter(Boolean);
        for (var i = 0; i < tokens.length; i++) {
          if (hay.indexOf(tokens[i]) === -1) return false;
        }
      }
      if (state.year && el.getAttribute("data-year") !== state.year) return false;
      if (state.type && el.getAttribute("data-type") !== state.type) return false;
      if (state.chip && chipAttr) {
        var val = el.getAttribute("data-" + chipAttr) || "";
        if (chipAttr === "tags") {
          if (val.split(/\s+/).indexOf(state.chip) === -1) return false;
        } else if (val !== state.chip) return false;
      }
      return true;
    }
    function renderPager(pages) {
      if (!pager) return;
      pager.innerHTML = "";
      if (pages <= 1) { pager.hidden = true; return; }
      pager.hidden = false;
      var list = [];
      var win = 2;
      for (var i = 1; i <= pages; i++) {
        if (i === 1 || i === pages || Math.abs(i - state.page) <= win) list.push(i);
        else if (list[list.length - 1] !== "…") list.push("…");
      }
      function add(label, page, current, disabled) {
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        if (current) b.setAttribute("aria-current", "page");
        if (disabled) b.disabled = true;
        if (page) b.addEventListener("click", function () {
          state.page = page; render();
          root.scrollIntoView({ behavior: "smooth", block: "start" });
        });
        pager.appendChild(b);
      }
      add("‹", state.page > 1 ? state.page - 1 : 0, false, state.page <= 1);
      list.forEach(function (p) {
        if (p === "…") add("…", 0, false, true);
        else add(String(p), p, p === state.page, false);
      });
      add("›", state.page < pages ? state.page + 1 : 0, false, state.page >= pages);
    }
    function render() {
      var filtered = items.filter(matches);
      filtered.sort(function (a, b) {
        var ta = ts(a), tb = ts(b);
        if (!ta && !tb) return order(a) - order(b);
        if (!ta) return 1;
        if (!tb) return -1;
        var d = ta - tb;
        if (d === 0) return order(a) - order(b);
        return state.sort === "desc" ? -d : d;
      });
      var pages = Math.max(1, Math.ceil(filtered.length / per));
      if (state.page > pages) state.page = pages;
      var start = (state.page - 1) * per;
      items.forEach(function (el) { el.hidden = true; });
      var pageItems = document.createDocumentFragment();
      filtered.forEach(function (el, i) {
        if (i >= start && i < start + per) {
          el.hidden = false;
          pageItems.appendChild(el);
        }
      });
      root.appendChild(pageItems);
      if (empty) empty.hidden = filtered.length !== 0;
      if (note) {
        var shown = Math.min(filtered.length, start + per);
        note.innerHTML = filtered.length
          ? "Найдено: <strong>" + filtered.length + "</strong> из " + total + (filtered.length > per ? " · показано " + (start + 1) + "–" + shown : "")
          : "Ничего не найдено. Измените запрос или сбросьте фильтры.";
      }
      if (loadMore) {
        loadMore.hidden = start + per >= filtered.length;
      }
      renderPager(pages);
    }
    var timer = null;
    if (search) {
      search.addEventListener("input", function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          state.query = search.value.trim().toLowerCase();
          state.page = 1;
          render();
        }, 140);
      });
    }
    if (yearSel) {
      yearSel.addEventListener("change", function () {
        state.year = yearSel.value; state.page = 1; render();
      });
    }
    if (typeSel) {
      typeSel.addEventListener("change", function () {
        state.type = typeSel.value; state.page = 1; render();
      });
    }
    sortBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        state.sort = b.getAttribute("data-sort");
        sortBtns.forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        state.page = 1;
        render();
      });
    });
    chips.forEach(function (c) {
      c.addEventListener("click", function () {
        chips.forEach(function (x) { x.setAttribute("aria-pressed", x === c ? "true" : "false"); });
        state.chip = c.getAttribute("data-" + (chipAttr === "tags" ? "tag" : "cat")) || "";
        state.page = 1;
        render();
      });
    });
    if (loadMore) {
      loadMore.addEventListener("click", function () {
        state.page += 1;
        render();
      });
    }
    render();
  }
  $$("[data-collection]").forEach(initCollection);

  /* ---------- модальное окно новости ---------- */
  var modal = $("#newsModal");
  function openNews(id, push) {
    if (!modal || !window.NEWS_DATA || !window.NEWS_DATA[id]) return;
    var d = window.NEWS_DATA[id];
    $("#newsModalTitle").textContent = d.title || "";
    $("#newsModalDate").textContent = d.dateText || "";
    $("#newsModalBody").innerHTML = d.html || "<p>Текст публикации доступен по ссылке на источник.</p>";
    if (!d.html && d.source) {
      $("#newsModalBody").innerHTML = '<p><a href="' + d.source + '" target="_blank" rel="noopener">Открыть публикацию на исходном сайте</a></p>';
    }
    if (typeof modal.showModal === "function") {
      if (!modal.open) modal.showModal();
    } else {
      modal.setAttribute("open", "");
    }
    if (push !== false) {
      try { history.replaceState(null, "", "#" + id); } catch (e) {}
    }
  }
  if (modal) {
    document.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-news]");
      if (btn) { e.preventDefault(); openNews(btn.getAttribute("data-news")); }
    });
    $$("[data-news-close]", modal).forEach(function (b) {
      b.addEventListener("click", function () {
        modal.close ? modal.close() : modal.removeAttribute("open");
        try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
      });
    });
    modal.addEventListener("click", function (e) {
      if (e.target === modal) modal.close();
    });
    modal.addEventListener("close", function () {
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    });
  }
  if (location.hash && /^#n\d+/.test(location.hash)) {
    window.addEventListener("load", function () { openNews(location.hash.slice(1), false); });
  }

  /* ---------- лайтбокс ---------- */
  var lb = $("#lightbox");
  var lbImg = $("#lightboxImg");
  var lbCount = $("#lightboxCount");
  var gallery = [];
  $$(".gallery-item").forEach(function (item, i) {
    var preview = item.querySelector("img");
    gallery.push({
      src: item.getAttribute("data-full"),
      alt: (preview && preview.getAttribute("alt")) || item.getAttribute("aria-label") || "Фотография диспансера"
    });
    item.addEventListener("click", function () { showLb(i); });
  });
  var lbIndex = 0;
  function showLb(i) {
    if (!lb) return;
    lbIndex = (i + gallery.length) % gallery.length;
    lbImg.src = gallery[lbIndex].src;
    lbImg.alt = gallery[lbIndex].alt;
    lbCount.textContent = (lbIndex + 1) + " / " + gallery.length;
    lb.classList.add("is-open");
    document.body.style.overflow = "hidden";
  }
  function hideLb() {
    if (!lb) return;
    lb.classList.remove("is-open");
    document.body.style.overflow = "";
  }
  if (lb) {
    $("[data-lb-close]", lb).addEventListener("click", hideLb);
    $("[data-lb-prev]", lb).addEventListener("click", function () { showLb(lbIndex - 1); });
    $("[data-lb-next]", lb).addEventListener("click", function () { showLb(lbIndex + 1); });
    lb.addEventListener("click", function (e) { if (e.target === lb) hideLb(); });
  }
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      hideLb();
      closeMobile();
    }
    if (lb && lb.classList.contains("is-open")) {
      if (e.key === "ArrowLeft") showLb(lbIndex - 1);
      if (e.key === "ArrowRight") showLb(lbIndex + 1);
    }
  });

  /* ---------- плавные якоря без скачка ---------- */
  $$('a[href^="#"]').forEach(function (a) {
    a.addEventListener("click", function (e) {
      var id = a.getAttribute("href").slice(1);
      if (!id) return;
      var el = document.getElementById(id);
      if (!el) return;
      e.preventDefault();
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      try { history.replaceState(null, "", "#" + id); } catch (er) {}
    });
  });
})();
