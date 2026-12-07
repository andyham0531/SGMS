/* ============================================================
   SGMS v2 — router (hash based)
   ============================================================ */
(function () {
  const S = (window.SGMS = window.SGMS || {});

  function parse(hash) {
    const raw = String(hash || location.hash || "").replace(/^#\/?/, "");
    const [path] = raw.split("?");
    const seg = path.split("/").filter(Boolean).map(decodeURIComponent);
    return {
      seg,
      name: seg[0] || "home",
      param: seg[1] || "",
      tab: seg[2] || "",
      raw,
    };
  }

  S.router = {
    parse,
    current() {
      return parse();
    },
    go(path, { replace = false } = {}) {
      const target = "#/" + String(path).replace(/^#?\/?/, "");
      if (replace) {
        history.replaceState(null, "", target);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      } else if (location.hash === target) {
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      } else {
        location.hash = target;
      }
    },
    href(path) {
      return "#/" + String(path).replace(/^#?\/?/, "");
    },
    onChange(fn) {
      window.addEventListener("hashchange", () => fn(parse()));
    },
  };

  S.route = S.router;
})();
