(function () {
  try {
    var savedTheme = localStorage.getItem('theme');
    var theme = savedTheme || 'dark';
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    document.documentElement.classList.add('preload');
    var removePreload = function () {
      setTimeout(function () {
        document.documentElement.classList.remove('preload');
      }, 100);
    };
    if (document.readyState === 'interactive' || document.readyState === 'complete') {
      removePreload();
    } else {
      window.addEventListener('DOMContentLoaded', removePreload, { once: true });
    }
  } catch (e) {}
})();
