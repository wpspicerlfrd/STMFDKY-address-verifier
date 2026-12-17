(() => {
  const PROTOCOLS_URL = "stmfd_protocols.json";
  const PROTOCOL_PDF_URL =
    "https://raw.githubusercontent.com/wpspicerlfrd/STMFDKY-address-verifier/main/St%20Matthews%20Medical%20Protocols%20Final%2012-16-2026.pdf";
  const PROTOCOL_PDF_FILENAME = "St Matthews Medical Protocols Final 12-16-2026.pdf";

  const state = {
    categories: [],
    allProtocols: [],
    selectedCategory: "ALL",
    searchQuery: "",
    activeProtocolId: null
  };

  const dom = {};

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&")
      .replace(/</g, "<")
      .replace(/>/g, ">")
      .replace(/"/g, """)
      .replace(/'/g, "'");
  }

  function formatInlineEmphasis(escapedLine) {
    return escapedLine
      .replace(
        /\b(Basic Care:|Advanced Care:|Paramedic Care:|Paramedic:|Indications:|Contraindications:|Dosage and administration:|Instructions:|Special Considerations:|Documentation Requirements:|Procedure:)\b/g,
        '<strong class="proto-section-label">$1</strong>'
      )
      .replace(/(\[G2\]|\[G3\])/g, '<span class="proto-tier-badge">$1</span>');
  }

  function renderProtocolContent(rawContent) {
    const lines = String(rawContent || "").split("\n");
    let activeTier = null; // "g2" | "g3" | null

    return lines
      .map((line) => {
        const trimmed = line.trim();
        const escaped = formatInlineEmphasis(escapeHtml(line));

        if (trimmed.includes("[GRADE 2") || trimmed.startsWith("[G2]")) {
          activeTier = "g2";
          return `<div class="protocol-line protocol-g2-line protocol-g2-header">${escaped}</div>`;
        }

        if (trimmed.includes("[GRADE 3") || trimmed.startsWith("[G3]")) {
          activeTier = "g3";
          return `<div class="protocol-line protocol-g3-line protocol-g3-header">${escaped}</div>`;
        }

        if (activeTier === "g2" && (trimmed.startsWith("- [G2]") || /^=+$/.test(trimmed))) {
          return `<div class="protocol-line protocol-g2-line">${escaped}</div>`;
        }

        if (activeTier === "g3" && (trimmed.startsWith("- [G3]") || /^#+$/.test(trimmed))) {
          return `<div class="protocol-line protocol-g3-line">${escaped}</div>`;
        }

        if (trimmed === "" || (!trimmed.startsWith("- ") && !trimmed.startsWith("  "))) {
          activeTier = null;
        }

        return `<div class="protocol-line">${escaped || "<br>"}</div>`;
      })
      .join("");
  }

  function mountPdfButtonUnderSubtitle() {
    if (document.getElementById("protocolPdfBar")) return;

    const protocolsTab = document.getElementById("protocolsTab");
    const subtitleEl =
      (protocolsTab && protocolsTab.querySelector("p")) ||
      [...document.querySelectorAll("p, div, span")].find((el) =>
        el.textContent.includes(
          "Search approved St. Matthews Fire & EMS clinical guidelines, procedures, and medications."
        )
      );

    const bar = document.createElement("div");
    bar.id = "protocolPdfBar";
    bar.className = "protocol-pdf-bar";
    bar.innerHTML = `
      <a
        id="downloadProtocolsPdfBtn"
        class="protocol-pdf-btn"
        href="${escapeHtml(PROTOCOL_PDF_URL)}"
        download="${escapeHtml(PROTOCOL_PDF_FILENAME)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        📄 Download Full Protocols PDF (12-16-2026)
      </a>
    `;

    if (subtitleEl && subtitleEl.parentNode) {
      subtitleEl.insertAdjacentElement("afterend", bar);
    } else if (dom.statusBox && dom.statusBox.parentNode) {
      dom.statusBox.insertAdjacentElement("beforebegin", bar);
    }
  }

  function ensureProtocolLayout() {
    const protocolsTab = document.getElementById("protocolsTab");
    if (!protocolsTab) return;

    // Hide the old unused placeholder element from index.html if present
    const legacyDetail = document.getElementById("protocolDetailView");
    if (legacyDetail) {
      legacyDetail.style.display = "none";
    }

    let layout = protocolsTab.querySelector(".protocols-layout");
    if (!layout) {
      layout = document.createElement("div");
      layout.className = "protocols-layout";

      const oldList = document.getElementById("protocolsList");
      const listEl = document.createElement("div");
      listEl.id = "protocolList";
      listEl.className = "protocol-list";
      if (oldList) {
        listEl.innerHTML = oldList.innerHTML;
        oldList.remove();
      }

      const detailEl = document.createElement("div");
      detailEl.id = "protocolDetail";
      detailEl.className = "protocol-detail";

      layout.appendChild(listEl);
      layout.appendChild(detailEl);

      const selectorBox = protocolsTab.querySelector(".selector-box");
      if (selectorBox && selectorBox.parentNode) {
        selectorBox.insertAdjacentElement("afterend", layout);
      } else {
        protocolsTab.appendChild(layout);
      }
    }

    if (!document.getElementById("protocolStatus")) {
      const statusEl = document.createElement("div");
      statusEl.id = "protocolStatus";
      statusEl.className = "protocol-status hidden";
      layout.insertAdjacentElement("beforebegin", statusEl);
    }
  }

  function normalizeProtocols(data) {
    const categories = Array.isArray(data?.categories) ? data.categories : [];
    const flattened = [];

    categories.forEach((cat) => {
      const catTitle = cat.title || "General";
      const list = Array.isArray(cat.protocols) ? cat.protocols : [];
      list.forEach((p) => {
        flattened.push({
          id: p.id || `${catTitle}-${p.title}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          title: p.title || "Untitled Protocol",
          category: catTitle,
          content: p.content || "",
          hasGrade2: /\[GRADE 2|\[G2\]/i.test(p.content || ""),
          hasGrade3: /\[GRADE 3|\[G3\]/i.test(p.content || "")
        });
      });
    });

    return { categories, flattened };
  }

  function populateCategorySelect(categories) {
    if (!dom.categorySelect) return;
    const current = state.selectedCategory;
    const options = [
      `<option value="ALL">All Categories</option>`,
      ...categories.map(
        (cat) => `<option value="${escapeHtml(cat.title)}">${escapeHtml(cat.title)}</option>`
      )
    ];
    dom.categorySelect.innerHTML = options.join("");
    if ([...dom.categorySelect.options].some((opt) => opt.value === current)) {
      dom.categorySelect.value = current;
    } else {
      state.selectedCategory = "ALL";
      dom.categorySelect.value = "ALL";
    }
  }

  function getFilteredProtocols() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.allProtocols.filter((item) => {
      const matchesCat =
        state.selectedCategory === "ALL" || item.category === state.selectedCategory;
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q)
      );
    });
  }

  function renderStatus(message, isError = false) {
    if (!dom.statusBox) return;
    if (!message) {
      dom.statusBox.textContent = "";
      dom.statusBox.className = "protocol-status hidden";
      return;
    }
    dom.statusBox.textContent = message;
    dom.statusBox.className = `protocol-status ${isError ? "protocol-error" : "protocol-info"}`;
  }

  function renderProtocolDetail(protocol) {
    if (!dom.detailContainer) return;
    if (!protocol) {
      dom.detailContainer.innerHTML = `
        <div class="protocol-placeholder">
          Select a protocol from the list to view full clinical guidelines, dosages, and restricted Grade 2 / Grade 3 airway & medication sections.
        </div>`;
      return;
    }

    const badges = [
      `<span class="proto-cat-pill">${escapeHtml(protocol.category)}</span>`,
      protocol.hasGrade2 ? `<span class="proto-pill-g2">Grade 2 Restricted</span>` : "",
      protocol.hasGrade3 ? `<span class="proto-pill-g3">Grade 3 Restricted</span>` : ""
    ]
      .filter(Boolean)
      .join(" ");

    dom.detailContainer.innerHTML = `
      <article class="protocol-detail-card">
        <div class="protocol-detail-header">
          <div>
            <div class="protocol-badges">${badges}</div>
            <h2 class="protocol-detail-title">${escapeHtml(protocol.title)}</h2>
          </div>
        </div>
        <div class="protocol-legend">
          <span class="legend-item legend-g2"><strong>Grade 2:</strong> Restricted Paramedic+ (Amber)</span>
          <span class="legend-item legend-g3"><strong>Grade 3:</strong> Restricted Grade 3 Paramedic Only (Red)</span>
        </div>
        <div class="protocol-body">${renderProtocolContent(protocol.content)}</div>
      </article>`;
  }

  function renderProtocolList() {
    if (dom.searchInput) {
      state.searchQuery = dom.searchInput.value || "";
    }
    if (dom.categorySelect) {
      state.selectedCategory = dom.categorySelect.value || "ALL";
    }

    if (!dom.listContainer) return;
    const matches = getFilteredProtocols();

    if (matches.length === 0) {
      dom.listContainer.innerHTML = `<div class="protocol-empty">No matching protocols found.</div>`;
      renderProtocolDetail(null);
      return;
    }

    if (!matches.some((p) => p.id === state.activeProtocolId)) {
      state.activeProtocolId = matches[0].id;
    }

    dom.listContainer.innerHTML = matches
      .map((item) => {
        const isActive = item.id === state.activeProtocolId;
        const preview = item.content.split("\n").find((l) => l.trim().length > 0) || "";
        return `
          <button type="button" class="protocol-card ${isActive ? "is-active" : ""}" data-protocol-id="${escapeHtml(item.id)}">
            <div class="protocol-card-top">
              <span class="protocol-card-title">${escapeHtml(item.title)}</span>
              <span class="protocol-card-tags">
                ${item.hasGrade2 ? '<span class="mini-tag mini-g2">G2</span>' : ""}
                ${item.hasGrade3 ? '<span class="mini-tag mini-g3">G3</span>' : ""}
              </span>
            </div>
            <div class="protocol-card-cat">${escapeHtml(item.category)}</div>
            <div class="protocol-card-preview">${escapeHtml(preview.slice(0, 110))}</div>
          </button>`;
      })
      .join("");

    const activeObj = matches.find((p) => p.id === state.activeProtocolId) || matches[0];
    renderProtocolDetail(activeObj);
  }

  function switchTab(tabName) {
    const buttons = document.querySelectorAll(".tab-btn[data-tab]");
    buttons.forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
    });

    const panels = document.querySelectorAll(".tab-content");
    panels.forEach((panel) => {
      panel.classList.toggle("active", panel.id === `${tabName}Tab`);
    });

    if (tabName === "protocols") {
      renderProtocolList();
    }
  }

  function bindEvents() {
    if (dom.searchInput) {
      dom.searchInput.addEventListener("input", (e) => {
        state.searchQuery = e.target.value || "";
        renderProtocolList();
      });
    }

    if (dom.categorySelect) {
      dom.categorySelect.addEventListener("change", (e) => {
        state.selectedCategory = e.target.value || "ALL";
        renderProtocolList();
      });
    }

    if (dom.listContainer) {
      dom.listContainer.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-protocol-id]");
        if (!btn) return;
        state.activeProtocolId = btn.getAttribute("data-protocol-id");
        renderProtocolList();
        if (dom.detailContainer && window.innerWidth < 900) {
          dom.detailContainer.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }
  }

  function cacheDom() {
    dom.searchInput =
      document.getElementById("protocolSearchInput") ||
      document.getElementById("protocolSearch") ||
      document.querySelector('input[placeholder*="Search condition"]');
    dom.categorySelect =
      document.getElementById("protocolCategorySelect") ||
      document.getElementById("protocolCategory") ||
      document.querySelector("#protocolsTab select");
    dom.statusBox =
      document.getElementById("protocolStatus") ||
      document.querySelector(".protocol-status");
    dom.listContainer =
      document.getElementById("protocolList") ||
      document.getElementById("protocolsList") ||
      document.querySelector(".protocol-list");
    dom.detailContainer =
      document.getElementById("protocolDetail") ||
      document.querySelector(".protocol-detail");
  }

  async function loadProtocols() {
    renderStatus("Loading St. Matthews Fire & EMS protocols...", false);
    try {
      const response = await fetch(`${PROTOCOLS_URL}?v=${Date.now()}`, {
        cache: "no-store"
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while fetching ${PROTOCOLS_URL}`);
      }
      const rawText = await response.text();
      const parsed = JSON.parse(rawText);
      const { categories, flattened } = normalizeProtocols(parsed);

      state.categories = categories;
      state.allProtocols = flattened;

      populateCategorySelect(categories);
      renderStatus("", false);
      renderProtocolList();
    } catch (err) {
      console.error("Failed to load protocols:", err);
      renderStatus(`Unable to load protocols (${err.message}).`, true);
      if (dom.listContainer) dom.listContainer.innerHTML = "";
      if (dom.detailContainer) dom.detailContainer.innerHTML = "";
    }
  }

  // Expose handlers expected by inline attributes in index.html
  window.switchTab = switchTab;
  window.renderProtocolsList = renderProtocolList;
  const fallbackNames = [
    "resetForm",
    "verifyAddress",
    "clearHistory",
    "updateEmergencyOptions",
    "evaluateDestination",
    "openNavAddress",
    "pickRandomRestaurant",
    "filterRestaurants",
    "setCategoryFilter",
    "copyAppUrl"
  ];
  fallbackNames.forEach((fnName) => {
    if (typeof window[fnName] !== "function") {
      window[fnName] = () => {};
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    ensureProtocolLayout();
    cacheDom();
    mountPdfButtonUnderSubtitle();
    bindEvents();
    loadProtocols();
  });
})();
