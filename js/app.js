import { cleanDataset, MAX_BYTES, parseAndClean } from './clean.js';
import { createChartCard } from './charts.js';
import {
  buildFilingMeta,
  buildFilingTags,
  buildKeyFigures,
  buildVerdict,
  describeFiling,
} from './story.js';

const INITIAL_TIMELINE_YEARS = 8;

const state = {
  sampleText: '',
  currentData: null,
  showAllYears: false,
  lastFocusedElement: null,
  highlightTimer: null,
};

const els = {
  datasetBanner: document.getElementById('dataset-banner'),
  datasetBannerText: document.getElementById('dataset-banner-text'),
  loadError: document.getElementById('load-error'),
  companyInitials: document.getElementById('company-initials'),
  companyName: document.getElementById('company-name'),
  filingCount: document.getElementById('filing-count'),
  checkCountLink: document.getElementById('check-count-link'),
  verdictText: document.getElementById('verdict-text'),
  keyFiguresGrid: document.getElementById('key-figures-grid'),
  chartsGrid: document.getElementById('charts-grid'),
  timelineList: document.getElementById('timeline-list'),
  toggleYearsBtn: document.getElementById('toggle-years-btn'),
  notesList: document.getElementById('notes-list'),
  openInputBtn: document.getElementById('open-input-btn'),
  inputBackdrop: document.getElementById('input-backdrop'),
  inputDialog: document.getElementById('input-dialog'),
  closeInputBtn: document.getElementById('close-input-btn'),
  jsonTextarea: document.getElementById('json-textarea'),
  jsonFileInput: document.getElementById('json-file-input'),
  selectedFileName: document.getElementById('selected-file-name'),
  inputError: document.getElementById('input-error'),
  showStoryBtn: document.getElementById('show-story-btn'),
  resetSampleBtn: document.getElementById('reset-sample-btn'),
};

function clearElement(el) {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function getInitials(companyName) {
  const words = companyName
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z0-9]/g, ''))
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function jumpToNote(noteId) {
  if (!noteId) return;
  const noteEl = document.getElementById(noteId);
  if (!noteEl) return;

  document.querySelectorAll('.note-card.is-highlighted').forEach((card) => {
    card.classList.remove('is-highlighted');
  });

  noteEl.classList.add('is-highlighted');
  noteEl.scrollIntoView({ behavior: 'auto', block: 'center' });
  noteEl.focus({ preventScroll: true });

  if (state.highlightTimer) {
    clearTimeout(state.highlightTimer);
  }
  state.highlightTimer = setTimeout(() => {
    noteEl.classList.remove('is-highlighted');
  }, 3000);
}

function renderSummary(cleaned) {
  if (cleaned.datasetNote) {
    els.datasetBannerText.textContent = cleaned.datasetNote;
    els.datasetBanner.hidden = false;
  } else {
    els.datasetBanner.hidden = true;
    els.datasetBannerText.textContent = '';
  }

  els.companyName.textContent = cleaned.company;
  els.companyInitials.textContent = getInitials(cleaned.company);
  document.title = `${cleaned.company} — Company Filing Story`;

  const count = cleaned.keptFilingsCount;
  els.filingCount.textContent = `${count} ${count === 1 ? 'filing' : 'filings'} analysed`;

  const noteCount = cleaned.dataNotes.length;
  els.checkCountLink.hidden = false;
  if (noteCount === 0) {
    els.checkCountLink.textContent = 'All checks clear';
    els.checkCountLink.classList.add('is-ok');
  } else {
    els.checkCountLink.textContent = `${noteCount} ${noteCount === 1 ? 'thing' : 'things'} to check`;
    els.checkCountLink.classList.remove('is-ok');
  }

  els.verdictText.textContent = buildVerdict(cleaned);
}

function renderKeyFigures(cleaned) {
  clearElement(els.keyFiguresGrid);
  const figures = buildKeyFigures(cleaned);

  for (const fig of figures) {
    const card = document.createElement('article');
    card.className = 'card figure-card';

    const label = document.createElement('div');
    label.className = 'figure-label';
    label.textContent = fig.label;
    card.appendChild(label);

    const subLabel = document.createElement('div');
    subLabel.className = 'figure-sublabel';
    subLabel.textContent = fig.subLabel;
    card.appendChild(subLabel);

    const value = document.createElement('div');
    value.className = 'figure-value';
    if (fig.tone === 'profit') value.classList.add('tone-profit');
    if (fig.tone === 'loss') value.classList.add('tone-loss');
    value.textContent = fig.value;
    card.appendChild(value);

    const helper = document.createElement('div');
    helper.className = 'figure-helper';
    if (fig.tone === 'loss') helper.classList.add('tone-loss');
    helper.appendChild(document.createTextNode(fig.helper));

    if (fig.noteId) {
      const link = document.createElement('a');
      link.href = `#${fig.noteId}`;
      link.className = 'inline-note-link';
      link.textContent = 'See note';
      link.addEventListener('click', (event) => {
        event.preventDefault();
        jumpToNote(fig.noteId);
      });
      helper.appendChild(link);
    }

    card.appendChild(helper);
    els.keyFiguresGrid.appendChild(card);
  }
}

function renderCharts(cleaned) {
  clearElement(els.chartsGrid);

  const revenueCard = createChartCard({
    series: cleaned.accountsSeries,
    metric: 'revenue',
    heading: 'Annual revenue',
    helperText: 'Total sales reported each financial year',
    onJumpToNote: jumpToNote,
  });

  const profitCard = createChartCard({
    series: cleaned.accountsSeries,
    metric: 'profit',
    heading: 'Annual profit and loss',
    helperText: 'Money made (or lost) after costs each financial year',
    onJumpToNote: jumpToNote,
  });

  els.chartsGrid.appendChild(revenueCard);
  els.chartsGrid.appendChild(profitCard);

  // Start both charts scrolled to the newest year once laid out in the DOM
  if (typeof revenueCard.scrollToLatest === 'function') revenueCard.scrollToLatest();
  if (typeof profitCard.scrollToLatest === 'function') profitCard.scrollToLatest();
  requestAnimationFrame(() => {
    if (typeof revenueCard.scrollToLatest === 'function') revenueCard.scrollToLatest();
    if (typeof profitCard.scrollToLatest === 'function') profitCard.scrollToLatest();
  });
}

function renderTimeline(cleaned) {
  clearElement(els.timelineList);

  const years = cleaned.timelineYears;
  if (!years || years.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'card';
    const p = document.createElement('p');
    p.className = 'empty-state';
    p.textContent = 'No valid filings to show on the timeline.';
    empty.appendChild(p);
    els.timelineList.appendChild(empty);
    els.toggleYearsBtn.hidden = true;
    return;
  }

  const hiddenCount = Math.max(0, years.length - INITIAL_TIMELINE_YEARS);
  // Keep latest 8 years visible in ascending order; button at top reveals earlier years
  const visibleYears = state.showAllYears || hiddenCount === 0
    ? years
    : years.slice(hiddenCount);

  const YEAR_THEMES = ['year-theme-purple', 'year-theme-green', 'year-theme-amber'];

  visibleYears.forEach((group, index) => {
    const card = document.createElement('article');
    const themeClass = YEAR_THEMES[index % YEAR_THEMES.length];
    card.className = `card timeline-year ${themeClass}`;

    const header = document.createElement('div');
    header.className = 'timeline-year-header';

    const heading = document.createElement('h3');
    heading.className = 'timeline-year-label';
    heading.textContent = group.financial_year === 'Undated'
      ? 'Undated'
      : `FY ${group.financial_year}`;
    header.appendChild(heading);

    if (group.isPartYear) {
      const partBadge = document.createElement('span');
      partBadge.className = 'badge badge-muted';
      partBadge.textContent = 'First part-year';
      header.appendChild(partBadge);
    }

    if (group.isMissingAccounts) {
      const gapBadge = document.createElement('span');
      gapBadge.className = 'badge badge-warn';
      gapBadge.textContent = 'No accounts';
      header.appendChild(gapBadge);
    }

    card.appendChild(header);

    const list = document.createElement('ul');
    list.className = 'timeline-events';

    if (group.isMissingAccounts && group.events.every((e) => e.formKey !== 'accounts')) {
      const gapItem = document.createElement('li');
      gapItem.className = 'timeline-event';
      const p = document.createElement('p');
      p.className = 'event-sentence is-missing';
      p.textContent = `Accounts for FY ${group.financial_year} are not in this data.`;
      gapItem.appendChild(p);
      list.appendChild(gapItem);
    }

    for (const filing of group.events) {
      const li = document.createElement('li');
      li.className = 'timeline-event';

      const sentence = document.createElement('p');
      sentence.className = 'event-sentence';
      sentence.textContent = describeFiling(filing);
      li.appendChild(sentence);

      const meta = document.createElement('div');
      meta.className = 'event-meta';
      meta.appendChild(document.createTextNode(buildFilingMeta(filing)));

      const tags = buildFilingTags(filing);
      for (const tag of tags) {
        const badge = document.createElement('span');
        badge.className = `badge badge-${tag.tone}`;
        badge.textContent = tag.label;

        if (tag.noteId) {
          const link = document.createElement('a');
          link.href = `#${tag.noteId}`;
          link.className = 'event-tag-link';
          link.addEventListener('click', (event) => {
            event.preventDefault();
            jumpToNote(tag.noteId);
          });
          link.appendChild(badge);
          meta.appendChild(link);
        } else {
          meta.appendChild(badge);
        }
      }

      li.appendChild(meta);
      list.appendChild(li);
    }

    card.appendChild(list);
    els.timelineList.appendChild(card);
  });

  if (hiddenCount > 0) {
    els.toggleYearsBtn.hidden = false;
    els.toggleYearsBtn.textContent = state.showAllYears
      ? `Hide earlier years`
      : `Show earlier years (${hiddenCount} more)`;
  } else {
    els.toggleYearsBtn.hidden = true;
  }
}

function renderDataNotes(cleaned) {
  clearElement(els.notesList);

  if (cleaned.dataNotes.length === 0) {
    const clearCard = document.createElement('div');
    clearCard.className = 'all-clear-card';
    clearCard.textContent = 'No issues found. Every filing passed our checks without changes.';
    els.notesList.appendChild(clearCard);
    return;
  }

  for (const note of cleaned.dataNotes) {
    const card = document.createElement('article');
    card.id = note.id;
    card.tabIndex = -1;
    card.className = `note-card severity-${note.severity}`;

    const header = document.createElement('div');
    header.className = 'note-header';

    const icon = document.createElement('span');
    icon.className = 'note-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = note.severity === 'warn' ? '!' : 'i';
    header.appendChild(icon);

    const title = document.createElement('h3');
    title.className = 'note-title';
    title.textContent = note.title;
    header.appendChild(title);

    card.appendChild(header);

    const foundP = document.createElement('p');
    foundP.className = 'note-body';
    const foundStrong = document.createElement('strong');
    foundStrong.textContent = 'Found: ';
    foundP.appendChild(foundStrong);
    foundP.appendChild(document.createTextNode(note.found));
    card.appendChild(foundP);

    const actionP = document.createElement('p');
    actionP.className = 'note-body';
    const actionStrong = document.createElement('strong');
    actionStrong.textContent = 'What we did: ';
    actionP.appendChild(actionStrong);
    actionP.appendChild(document.createTextNode(note.action));
    card.appendChild(actionP);

    if ((note.filingIds && note.filingIds.length > 0) || note.financialYear) {
      const meta = document.createElement('div');
      meta.className = 'note-meta';
      const parts = [];
      if (note.financialYear) parts.push(`FY ${note.financialYear}`);
      if (note.filingIds && note.filingIds.length > 0) {
        const prefix = note.filingIds.length === 1 ? 'Filing' : 'Filings';
        parts.push(`${prefix}: ${note.filingIds.join(', ')}`);
      }
      meta.textContent = parts.join(' · ');
      card.appendChild(meta);
    }

    els.notesList.appendChild(card);
  }
}

function renderStory(cleaned) {
  state.currentData = cleaned;
  state.showAllYears = false;
  els.loadError.hidden = true;

  renderSummary(cleaned);
  renderKeyFigures(cleaned);
  renderCharts(cleaned);
  renderTimeline(cleaned);
  renderDataNotes(cleaned);
}

function showInputError(message) {
  els.inputError.textContent = message;
  els.inputError.hidden = false;
}

function clearInputError() {
  els.inputError.textContent = '';
  els.inputError.hidden = true;
}

function openInputPanel() {
  state.lastFocusedElement = document.activeElement;
  clearInputError();
  els.inputBackdrop.hidden = false;
  document.body.style.overflow = 'hidden';
  els.jsonTextarea.focus();
}

function closeInputPanel() {
  els.inputBackdrop.hidden = true;
  document.body.style.overflow = '';
  if (state.lastFocusedElement && typeof state.lastFocusedElement.focus === 'function') {
    state.lastFocusedElement.focus();
  }
}

function applyRawInput(rawText, byteSize = null) {
  const outcome = parseAndClean(rawText, byteSize);
  if (!outcome.ok) {
    showInputError(outcome.error);
    return false;
  }
  clearInputError();
  renderStory(outcome.result);
  closeInputPanel();
  return true;
}

function resetToSample() {
  if (!state.sampleText) {
    showInputError('Sample data is not loaded yet.');
    return;
  }
  els.jsonTextarea.value = state.sampleText;
  els.selectedFileName.textContent = 'Sample dataset';
  els.jsonFileInput.value = '';
  clearInputError();

  const outcome = parseAndClean(state.sampleText);
  if (outcome.ok) {
    renderStory(outcome.result);
    closeInputPanel();
  } else {
    showInputError(outcome.error);
  }
}

function bindEvents() {
  els.openInputBtn.addEventListener('click', openInputPanel);
  els.closeInputBtn.addEventListener('click', closeInputPanel);

  els.inputBackdrop.addEventListener('click', (event) => {
    if (event.target === els.inputBackdrop) {
      closeInputPanel();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !els.inputBackdrop.hidden) {
      closeInputPanel();
    }
  });

  els.checkCountLink.addEventListener('click', (event) => {
    event.preventDefault();
    const notesEl = document.getElementById('data-notes');
    if (notesEl) {
      notesEl.scrollIntoView({ behavior: 'auto', block: 'start' });
      notesEl.focus({ preventScroll: true });
    }
  });

  els.toggleYearsBtn.addEventListener('click', () => {
    state.showAllYears = !state.showAllYears;
    if (state.currentData) {
      renderTimeline(state.currentData);
    }
  });

  window.addEventListener('resize', () => {
    els.chartsGrid.querySelectorAll('.chart-card').forEach((card) => {
      if (typeof card.scrollToLatest === 'function') {
        card.scrollToLatest();
      }
    });
  });

  els.showStoryBtn.addEventListener('click', () => {
    applyRawInput(els.jsonTextarea.value);
  });

  els.resetSampleBtn.addEventListener('click', resetToSample);

  els.jsonFileInput.addEventListener('change', () => {
    const file = els.jsonFileInput.files && els.jsonFileInput.files[0];
    if (!file) return;

    els.selectedFileName.textContent = file.name;
    clearInputError();

    if (file.size > MAX_BYTES) {
      showInputError('This file is too large. The limit is 2 MB or 5,000 filings.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      els.jsonTextarea.value = text;
      applyRawInput(text, file.size);
    };
    reader.onerror = () => {
      showInputError('We could not read that file. Try pasting the JSON text instead.');
    };
    reader.readAsText(file);
  });
}

async function init() {
  bindEvents();
  try {
    const response = await fetch('./data/sample.json');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const rawText = await response.text();
    state.sampleText = rawText;

    const outcome = parseAndClean(rawText);
    if (!outcome.ok) {
      els.loadError.textContent = outcome.error;
      els.loadError.hidden = false;
      els.companyName.textContent = 'Could not load sample data';
      return;
    }
    els.jsonTextarea.value = rawText;
    els.selectedFileName.textContent = 'Sample dataset';
    renderStory(outcome.result);
  } catch {
    const fallback = cleanDataset({ company: 'Unnamed company', filings: [] });
    els.loadError.textContent =
      'Could not load ./data/sample.json. Serve this folder with a local web server (for example: python -m http.server) and open http://localhost:8000.';
    els.loadError.hidden = false;
    els.companyName.textContent = 'Unable to load sample';
    els.verdictText.textContent = fallback.error || '';
  }
}

init();
