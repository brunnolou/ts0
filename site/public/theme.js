try {
  const theme = localStorage.getItem("ts0-theme")
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme
  }
} catch {}
