// Static preview: shows one screen at a time by the address hash. No data, no behaviour.
(function () {
  var sections = Array.prototype.slice.call(document.querySelectorAll('section[data-screen]'));
  var head = document.getElementById('study-head');
  var tabs = document.getElementById('study-tabs');
  var tbList = document.getElementById('toolbar-list');
  var tbStudy = document.getElementById('toolbar-study');
  var crumbs = document.getElementById('crumbs');
  var status = document.getElementById('sh-status');

  var STATUS = {
    paused: '<span class="tag warn">Paused</span>',
    'search-running': '<span class="tag info">Searching…</span>',
    'conclusions-stale': '<span class="tag warn">Summary stale</span>',
    edited: '<span class="tag warn">Needs review</span>',
    'conclusions-insufficient': '<span class="tag">Data insufficient</span>',
    'questions-uncertain': '<span class="tag warn">Send uncertain</span>'
  };

  // Shows the section of this screen and hides the others; null when no section has it.
  function openSection(id) {
    var found = null;
    sections.forEach(function (s) {
      var ids = s.getAttribute('data-screen').split(' ');
      var on = ids.indexOf(id) !== -1;
      s.style.display = on ? '' : 'none';
      if (on) found = s;
    });
    return found;
  }
  // The head, tabs and toolbar of one study, or those of the list of studies.
  function showStudyFrame(study) {
    head.style.display = study ? 'block' : 'none';
    tabs.style.display = study ? 'flex' : 'none';
    tbList.style.display = study ? 'none' : 'flex';
    tbStudy.style.display = study ? 'flex' : 'none';
    crumbs.innerHTML = study
      ? '<a class="page-title" href="#list">Research</a><span class="sep">›</span><span class="crumb-sub">What should VIVAA offer Miami parents first…</span>'
      : '<span class="page-title">Research</span>';
  }

  function show() {
    var id = (location.hash || '#list').slice(1);
    var found = openSection(id);
    if (!found) { id = 'list'; found = sections[0]; found.style.display = ''; }
    showStudyFrame(found.hasAttribute('data-study'));
    status.innerHTML = STATUS[id] || '<span class="tag info">Collecting replies</span>';
    var tab = found.getAttribute('data-tab');
    document.querySelectorAll('.segmented-option[data-tab]').forEach(function (t) {
      t.classList.toggle('on', t.getAttribute('data-tab') === tab);
    });
    // Variant blocks inside shared sections
    toggle('.only-error', id === 'new-error');
    toggle('.only-new', id === 'new');
    toggle('.only-stale', id === 'conclusions-stale');
    toggle('.only-edited', id === 'edited');
    toggle('.only-clarify', id === 'clarify');
    document.querySelectorAll('.pv-group a').forEach(function (a) {
      a.classList.toggle('cur', a.getAttribute('href') === '#' + id);
    });
    document.querySelector('.page').scrollTop = 0;
  }
  function toggle(sel, on) {
    document.querySelectorAll(sel).forEach(function (el) { el.style.display = on ? (el.tagName === 'TEXTAREA' ? 'block' : '') : 'none'; });
    if (on) document.querySelectorAll(sel).forEach(function (el) { if (el.classList.contains('note') || el.classList.contains('clarify')) el.style.display = 'block'; });
  }
  window.addEventListener('hashchange', show);
  show();
})();
