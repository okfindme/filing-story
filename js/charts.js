import { formatMoney, formatMoneyShort } from './format.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined) {
      el.setAttribute(key, String(value));
    }
  }
  if (text !== null) {
    el.textContent = text;
  }
  return el;
}

function getBarMarker(slot) {
  const rec = slot.record;
  if (!rec) return null;
  if (rec.unitCorrection) {
    return {
      text: 'U',
      title: `Unit corrected from ${rec.unitCorrection.fromUnit} to ${rec.unitCorrection.toUnit}`,
      noteId: rec.noteIds.find((id) => id) || null,
      fill: '#FEF3C7',
      stroke: '#A75707',
      textFill: '#A75707',
    };
  }
  if (rec.unitSuspect) {
    return {
      text: '!',
      title: 'Unusual jump in figures — check data notes',
      noteId: rec.noteIds.find((id) => id) || null,
      fill: '#FEF3C7',
      stroke: '#A75707',
      textFill: '#A75707',
    };
  }
  if (rec.revisedFrom) {
    return {
      text: 'R',
      title: `Revised filing (replaces ${rec.revisedFrom.id})`,
      noteId: rec.noteIds.find((id) => id) || null,
      fill: '#F6EFF8',
      stroke: '#864D94',
      textFill: '#864D94',
    };
  }
  return null;
}

function shortFY(fy) {
  return fy;
}

function renderBarSVG({ series, metric, title, description, onJumpToNote }) {
  const count = series.length;
  const slotWidth = count <= 10 ? 54 : 56;
  const padLeft = 10;
  const padRight = 10;
  const padTop = 44;
  const padBottom = 48;
  const width = Math.max(300, padLeft + padRight + count * slotWidth);
  const height = metric === 'profit' ? 286 : 252;
  const plotHeight = height - padTop - padBottom;

  const values = series
    .map((s) => (metric === 'revenue' ? s.revenue_inr : s.profit_inr))
    .filter((v) => typeof v === 'number' && Number.isFinite(v));

  let maxVal = Math.max(0, ...values);
  let minVal = Math.min(0, ...values);

  if (maxVal === 0 && minVal === 0) {
    maxVal = 100;
  }
  // Ensure loss bars have clear breathing room below zero line
  const range = maxVal - minVal || 1;
  const zeroY = padTop + (maxVal / range) * plotHeight;
  const barWidth = Math.min(34, Math.max(24, slotWidth - 20));

  const svg = svgEl('svg', {
    class: 'chart-svg',
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-labelledby': `${metric}-chart-title ${metric}-chart-desc`,
  });

  svg.appendChild(svgEl('title', { id: `${metric}-chart-title` }, title));
  svg.appendChild(svgEl('desc', { id: `${metric}-chart-desc` }, description));

  // Subtle horizontal guide lines
  const guides = metric === 'profit' && minVal < 0
    ? [maxVal, maxVal / 2, minVal]
    : [maxVal, maxVal * 0.66, maxVal * 0.33];

  for (const g of guides) {
    if (g === 0) continue;
    const gy = padTop + ((maxVal - g) / range) * plotHeight;
    if (gy < padTop - 2 || gy > padTop + plotHeight + 2) continue;
    svg.appendChild(
      svgEl('line', {
        x1: padLeft,
        x2: width - padRight,
        y1: gy.toFixed(1),
        y2: gy.toFixed(1),
        stroke: '#E5E7EB',
        'stroke-width': 1,
      })
    );
  }

  // Zero baseline
  svg.appendChild(
    svgEl('line', {
      x1: padLeft,
      x2: width - padRight,
      y1: zeroY.toFixed(1),
      y2: zeroY.toFixed(1),
      stroke: minVal < 0 ? '#192839' : '#D1D5DB',
      'stroke-width': minVal < 0 ? 1.5 : 1,
    })
  );

  // Bars & labels
  series.forEach((slot, index) => {
    const cx = padLeft + index * slotWidth + slotWidth / 2;
    const x = cx - barWidth / 2;
    const value = metric === 'revenue' ? slot.revenue_inr : slot.profit_inr;
    const marker = getBarMarker(slot);

    // X-axis FY label
    svg.appendChild(
      svgEl(
        'text',
        {
          x: cx,
          y: height - 14,
          'text-anchor': 'middle',
          class: 'chart-axis-label',
        },
        shortFY(slot.financial_year)
      )
    );

    if (value === null || !Number.isFinite(value)) {
      const boxHeight = Math.min(48, Math.max(26, zeroY - padTop - 8));
      const boxY = Math.max(padTop + 4, zeroY - boxHeight);
      svg.appendChild(
        svgEl('rect', {
          x: x.toFixed(1),
          y: boxY.toFixed(1),
          width: barWidth,
          height: boxHeight.toFixed(1),
          rx: 4,
          fill: '#F9FAFB',
          stroke: '#D1D5DB',
          'stroke-dasharray': '4 3',
        })
      );
      svg.appendChild(
        svgEl(
          'text',
          {
            x: cx,
            y: (boxY + boxHeight / 2 + 3.5).toFixed(1),
            'text-anchor': 'middle',
            class: 'chart-nodata-label',
          },
          'No data'
        )
      );
      return;
    }

    const barHeight = value === 0 ? 2 : Math.max(4, (Math.abs(value) / range) * plotHeight);
    const isNegative = value < 0;
    const y = isNegative ? zeroY : zeroY - barHeight;

    let fill = '#A860B9';
    if (metric === 'profit') {
      fill = isNegative ? '#B91C1C' : '#23794B';
    }

    const rect = svgEl('rect', {
      x: x.toFixed(1),
      y: y.toFixed(1),
      width: barWidth,
      height: barHeight.toFixed(1),
      rx: 3,
      fill,
    });
    rect.appendChild(
      svgEl('title', {}, `FY ${slot.financial_year}: ${formatMoney(value)}${isNegative ? ' (Loss)' : ''}`)
    );
    svg.appendChild(rect);

    // Always-visible value label (no hover required)
    const labelText = formatMoneyShort(value);
    const labelY = isNegative ? y + barHeight + 13 : y - 6;
    svg.appendChild(
      svgEl(
        'text',
        {
          x: cx,
          y: labelY.toFixed(1),
          'text-anchor': 'middle',
          class: isNegative ? 'chart-value-label chart-value-loss' : 'chart-value-label',
        },
        labelText
      )
    );

    // Optional marker badge for corrected / revised / suspect figures
    if (marker && marker.noteId) {
      const markerY = isNegative ? padTop - 16 : Math.max(12, labelY - 22);
      const link = svgEl('a', {
        href: `#${marker.noteId}`,
        class: 'chart-marker-link',
        'aria-label': `FY ${slot.financial_year}: ${marker.title}. Jump to data note.`,
      });
      link.addEventListener('click', (event) => {
        if (onJumpToNote) {
          event.preventDefault();
          onJumpToNote(marker.noteId);
        }
      });
      link.appendChild(svgEl('title', {}, `${marker.title} — click to view note`));
      link.appendChild(
        svgEl('circle', {
          cx,
          cy: markerY.toFixed(1),
          r: 8.5,
          fill: marker.fill,
          stroke: marker.stroke,
          'stroke-width': 1.25,
        })
      );
      link.appendChild(
        svgEl(
          'text',
          {
            x: cx,
            y: (markerY + 3.5).toFixed(1),
            'text-anchor': 'middle',
            fill: marker.textFill,
            class: 'chart-marker-text',
          },
          marker.text
        )
      );
      svg.appendChild(link);
    }
  });

  return svg;
}

function buildDataTable(series, metric, onJumpToNote) {
  const wrap = document.createElement('div');
  wrap.className = 'chart-table-wrap';

  const table = document.createElement('table');
  table.className = 'data-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const heading of ['Financial year', metric === 'revenue' ? 'Revenue' : 'Profit / loss', 'Filing']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = heading;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const slot of series) {
    const tr = document.createElement('tr');

    const fyCell = document.createElement('td');
    fyCell.textContent = `FY ${slot.financial_year}`;
    tr.appendChild(fyCell);

    const valCell = document.createElement('td');
    valCell.className = 'num';
    const val = metric === 'revenue' ? slot.revenue_inr : slot.profit_inr;
    if (val === null || !Number.isFinite(val)) {
      valCell.textContent = 'No data';
      valCell.classList.add('muted-cell');
    } else if (val < 0) {
      valCell.textContent = `${formatMoney(val)} (Loss)`;
      valCell.classList.add('loss-cell');
    } else {
      valCell.textContent = formatMoney(val);
    }
    tr.appendChild(valCell);

    const filingCell = document.createElement('td');
    if (slot.record) {
      filingCell.textContent = slot.record.id;
      const marker = getBarMarker(slot);
      if (marker && marker.noteId) {
        const space = document.createTextNode(' ');
        const btn = document.createElement('a');
        btn.href = `#${marker.noteId}`;
        btn.className = 'inline-note-link';
        btn.textContent = marker.text === 'U' ? 'Unit corrected' : marker.text === 'R' ? 'Revised' : 'Check';
        btn.addEventListener('click', (event) => {
          if (onJumpToNote) {
            event.preventDefault();
            onJumpToNote(marker.noteId);
          }
        });
        filingCell.appendChild(space);
        filingCell.appendChild(btn);
      }
    } else {
      filingCell.textContent = '—';
      filingCell.classList.add('muted-cell');
    }
    tr.appendChild(filingCell);

    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

/**
 * Create a complete chart card element with SVG view and "View as table" toggle.
 */
export function createChartCard({ series, metric, heading, helperText, onJumpToNote }) {
  const card = document.createElement('article');
  card.className = 'card chart-card';

  const header = document.createElement('div');
  header.className = 'chart-card-header';

  const titleWrap = document.createElement('div');
  const h3 = document.createElement('h3');
  h3.className = 'chart-title';
  h3.textContent = heading;
  titleWrap.appendChild(h3);

  const sub = document.createElement('p');
  sub.className = 'chart-subtitle';
  sub.textContent = helperText;
  titleWrap.appendChild(sub);

  header.appendChild(titleWrap);

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'btn btn-secondary btn-compact';
  toggleBtn.textContent = 'View as table';
  toggleBtn.setAttribute('aria-pressed', 'false');
  header.appendChild(toggleBtn);

  card.appendChild(header);

  if (!series || series.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No accounts available to chart.';
    card.appendChild(empty);
    toggleBtn.hidden = true;
    return card;
  }

  const firstFY = series[0].financial_year;
  const lastFY = series[series.length - 1].financial_year;
  const description =
    metric === 'revenue'
      ? `Bar chart of annual revenue from FY ${firstFY} to FY ${lastFY}. Gaps are shown as No data.`
      : `Bar chart of annual profit and loss from FY ${firstFY} to FY ${lastFY}. Losses extend below the zero line.`;

  const scrollHint = document.createElement('p');
  scrollHint.className = 'chart-scroll-hint';
  scrollHint.textContent = '← Swipe sideways to see earlier years →';
  scrollHint.hidden = true;
  card.appendChild(scrollHint);

  const scrollBox = document.createElement('div');
  scrollBox.className = 'chart-scroll';
  scrollBox.tabIndex = 0;
  scrollBox.setAttribute('role', 'region');
  scrollBox.setAttribute('aria-label', `${heading} chart scroll area`);

  const svg = renderBarSVG({
    series,
    metric,
    title: heading,
    description,
    onJumpToNote,
  });
  scrollBox.appendChild(svg);
  card.appendChild(scrollBox);

  // Legend row for markers only if present in this dataset
  const hasUnitCorrection = series.some((s) => s.record && s.record.unitCorrection);
  const hasRevision = series.some((s) => s.record && s.record.revisedFrom);
  const hasSuspect = series.some((s) => s.record && s.record.unitSuspect);
  const hasLoss = metric === 'profit' && series.some((s) => s.profit_inr !== null && s.profit_inr < 0);

  if (hasUnitCorrection || hasRevision || hasSuspect || hasLoss) {
    const legend = document.createElement('div');
    legend.className = 'chart-legend';
    if (hasLoss) {
      const item = document.createElement('span');
      item.className = 'legend-item';
      const dot = document.createElement('span');
      dot.className = 'legend-swatch swatch-loss';
      item.appendChild(dot);
      item.appendChild(document.createTextNode('Loss (below zero)'));
      legend.appendChild(item);
    }
    if (hasUnitCorrection) {
      const item = document.createElement('span');
      item.className = 'legend-item';
      const badge = document.createElement('span');
      badge.className = 'legend-pill pill-warn';
      badge.textContent = 'U';
      item.appendChild(badge);
      item.appendChild(document.createTextNode('Unit corrected'));
      legend.appendChild(item);
    }
    if (hasRevision) {
      const item = document.createElement('span');
      item.className = 'legend-item';
      const badge = document.createElement('span');
      badge.className = 'legend-pill pill-brand';
      badge.textContent = 'R';
      item.appendChild(badge);
      item.appendChild(document.createTextNode('Revised filing'));
      legend.appendChild(item);
    }
    if (hasSuspect) {
      const item = document.createElement('span');
      item.className = 'legend-item';
      const badge = document.createElement('span');
      badge.className = 'legend-pill pill-warn';
      badge.textContent = '!';
      item.appendChild(badge);
      item.appendChild(document.createTextNode('Flagged jump'));
      legend.appendChild(item);
    }
    card.appendChild(legend);
  }

  const tableView = buildDataTable(series, metric, onJumpToNote);
  tableView.hidden = true;
  card.appendChild(tableView);

  const scrollToLatest = () => {
    const overflows = scrollBox.scrollWidth > scrollBox.clientWidth;
    scrollHint.hidden = !overflows;
    if (overflows) {
      scrollBox.scrollLeft = scrollBox.scrollWidth;
    }
  };

  toggleBtn.addEventListener('click', () => {
    const showingTable = !tableView.hidden;
    tableView.hidden = showingTable;
    scrollBox.hidden = !showingTable;
    scrollHint.hidden = !showingTable || scrollBox.scrollWidth <= scrollBox.clientWidth;
    toggleBtn.textContent = showingTable ? 'View as table' : 'View as chart';
    toggleBtn.setAttribute('aria-pressed', String(!showingTable));
    if (showingTable) {
      scrollToLatest();
    }
  });

  // Expose helper so app.js can scroll right after appending to the DOM
  card.scrollToLatest = scrollToLatest;

  return card;
}
