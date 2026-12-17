function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&")
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .replace(/"/g, """);
}

function renderProtocolContent(rawContent) {
  const lines = String(rawContent || "").split("\n");
  let activeTier = null; // "g2" | "g3" | null

  return lines
    .map((line) => {
      const trimmed = line.trim();
      const escaped = escapeHtml(line);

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

      if (trimmed === "" || !trimmed.startsWith("- ")) {
        activeTier = null;
      }

      return `<div class="protocol-line">${escaped || "<br>"}</div>`;
    })
    .join("");
}
