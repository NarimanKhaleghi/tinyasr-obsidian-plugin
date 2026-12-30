/* Progressive enhancement only: all content and navigation work without JavaScript. */
(function () {
  "use strict";

  var root = document.documentElement;
  var isFa = root.lang === "fa";
  var text = isFa
    ? {
        toDark: "تغییر به پوستهٔ تاریک",
        toLight: "تغییر به پوستهٔ روشن",
        pause: "توقف انیمیشن",
        play: "پخش انیمیشن",
        copied: "کپی شد",
        copyFailed: "کپی نشد",
      }
    : {
        toDark: "Switch to dark theme",
        toLight: "Switch to light theme",
        pause: "Pause animation",
        play: "Play animation",
        copied: "Copied",
        copyFailed: "Copy failed",
      };

  // ---------- theme ----------
  var darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  var themeButton = document.getElementById("theme-toggle");
  var themeMetas = document.querySelectorAll('meta[name="theme-color"]');

  function effectiveTheme() {
    var explicit = root.dataset.theme;
    if (explicit === "dark" || explicit === "light") return explicit;
    return darkQuery.matches ? "dark" : "light";
  }

  function syncTheme() {
    var theme = effectiveTheme();
    if (themeButton) {
      themeButton.setAttribute("aria-label", theme === "dark" ? text.toLight : text.toDark);
      themeButton.setAttribute("title", theme === "dark" ? text.toLight : text.toDark);
    }
    var color = theme === "dark" ? "#0d0b12" : "#f7f4fb";
    themeMetas.forEach(function (meta) {
      meta.setAttribute("content", color);
    });
  }

  if (themeButton) {
    syncTheme();
    themeButton.addEventListener("click", function () {
      var next = effectiveTheme() === "dark" ? "light" : "dark";
      root.dataset.theme = next;
      try {
        localStorage.setItem("tinyasr-theme", next);
      } catch {}
      syncTheme();
    });
  }

  if (darkQuery.addEventListener) {
    darkQuery.addEventListener("change", function () {
      if (!root.dataset.theme) syncTheme();
    });
  }

  // ---------- motion toggle ----------
  var motionButton = document.getElementById("motion-toggle");

  function syncMotion() {
    if (!motionButton) return;
    var paused = root.classList.contains("motion-paused");
    motionButton.setAttribute("aria-pressed", paused ? "true" : "false");
    motionButton.textContent = paused ? text.play : text.pause;
  }

  try {
    if (localStorage.getItem("tinyasr-motion") === "paused") root.classList.add("motion-paused");
  } catch {}

  if (motionButton) {
    syncMotion();
    motionButton.addEventListener("click", function () {
      var paused = root.classList.toggle("motion-paused");
      try {
        localStorage.setItem("tinyasr-motion", paused ? "paused" : "playing");
      } catch {}
      syncMotion();
    });
  }

  // ---------- scroll reveals ----------
  var reveals = Array.prototype.slice.call(document.querySelectorAll(".reveal"));
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduceMotion && "IntersectionObserver" in window && reveals.length) {
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    reveals.forEach(function (el) {
      observer.observe(el);
    });
  } else {
    reveals.forEach(function (el) {
      el.classList.add("is-visible");
    });
  }

  // ---------- copy buttons ----------
  document.querySelectorAll("[data-copy]").forEach(function (button) {
    var original = button.textContent;
    var timer = null;
    button.addEventListener("click", function () {
      var block = button.closest(".code-block");
      var code = block ? block.querySelector("code") : null;
      if (!code || !navigator.clipboard || !navigator.clipboard.writeText) {
        button.textContent = text.copyFailed;
        return;
      }
      navigator.clipboard.writeText(code.textContent || "").then(
        function () {
          button.textContent = text.copied;
          button.classList.add("copied");
          window.setTimeout(function () {
            button.textContent = original;
            button.classList.remove("copied");
          }, 1800);
        },
        function () {
          button.textContent = text.copyFailed;
          window.setTimeout(function () {
            button.textContent = original;
          }, 1800);
        }
      );
      if (timer) window.clearTimeout(timer);
    });
  });
})();
