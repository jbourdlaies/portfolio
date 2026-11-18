import * as d3 from 'https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm';
import scrollama from 'https://cdn.jsdelivr.net/npm/scrollama@3.2.0/+esm';

async function loadData() {
  const data = await d3.csv('loc.csv', (row) => ({
    ...row,
    line: Number(row.line),
    depth: Number(row.depth),
    length: Number(row.length),
    date: new Date(row.date + 'T00:00' + row.timezone),
    datetime: new Date(row.datetime),
  }));

  return data;
}

function processCommits(data) {
  return d3
    .groups(data, (d) => d.commit)
    .map(([commit, lines]) => {
      const first = lines[0];
      const { author, date, time, timezone, datetime } = first;

      const ret = {
        id: commit,
        url: 'https://github.com/vis-society/lab-7/commit/' + commit,
        author,
        date,
        time,
        timezone,
        datetime,
        hourFrac:
          datetime.getHours() + datetime.getMinutes() / 60,
        totalLines: lines.length,
      };

      Object.defineProperty(ret, 'lines', {
        value: lines,
        enumerable: false,
        writable: false,
        configurable: false,
      });

      return ret;
    })
    .sort((a, b) => a.datetime - b.datetime);
}

let data = await loadData();
let commits = processCommits(data);

let commitProgress = 100;

let timeScale = d3
  .scaleTime()
  .domain([
    d3.min(commits, (d) => d.datetime),
    d3.max(commits, (d) => d.datetime),
  ])
  .range([0, 100]);

let commitMaxTime = timeScale.invert(commitProgress);

let filteredCommits = commits;

let xScale;
let yScale;
let rScale;
let svg;
let dots;

let colors = d3.scaleOrdinal(d3.schemeTableau10);

function renderCommitInfo(commitsToDisplay) {
  const lines = commitsToDisplay.flatMap((d) => d.lines);

  const stats = d3.select('#stats');
  stats.selectAll('*').remove();

  const dl = stats.append('dl').attr('class', 'stats');

  dl.append('dt')
    .html('Total <abbr title="Lines of code">LOC</abbr>');
  dl.append('dd').text(lines.length);

  dl.append('dt').text('Total commits');
  dl.append('dd').text(commitsToDisplay.length);

  const numFiles = d3.group(lines, (d) => d.file).size;

  dl.append('dt').text('Number of files');
  dl.append('dd').text(numFiles);

  const fileLengths = d3.rollups(
    lines,
    (v) => d3.max(v, (d) => d.line),
    (d) => d.file
  );

  const averageFileLength = d3.mean(
    fileLengths,
    (d) => d[1]
  );

  dl.append('dt').text('Average file length');
  dl.append('dd').text(
    averageFileLength == null
      ? '0 lines'
      : averageFileLength.toFixed(1) + ' lines'
  );

  const longestFile = d3.greatest(
    fileLengths,
    (d) => d[1]
  );

  dl.append('dt').text('Longest file');
  dl.append('dd').text(
    longestFile
      ? `${longestFile[0]} (${longestFile[1]} lines)`
      : 'N/A'
  );

  const averageLineLength = d3.mean(
    lines,
    (d) => d.length
  );

  dl.append('dt').text('Average line length');
  dl.append('dd').text(
    averageLineLength == null
      ? '0 characters'
      : averageLineLength.toFixed(1) + ' characters'
  );
}

function renderTooltipContent(commit) {
  const link = document.getElementById('commit-link');
  const date = document.getElementById('commit-date');

  if (!commit) return;

  link.href = commit.url;
  link.textContent = commit.id;

  date.textContent = commit.datetime?.toLocaleString('en', {
    dateStyle: 'full',
  });
}

function updateTooltipVisibility(isVisible) {
  const tooltip = document.getElementById('commit-tooltip');
  tooltip.hidden = !isVisible;
}

function updateTooltipPosition(event) {
  const tooltip = document.getElementById('commit-tooltip');

  tooltip.style.left = `${event.clientX}px`;
  tooltip.style.top = `${event.clientY}px`;
}

function isCommitSelected(selection, commit) {
  if (!selection) return false;

  const [[x0, y0], [x1, y1]] = selection;

  const x = xScale(commit.datetime);
  const y = yScale(commit.hourFrac);

  return (
    x >= x0 &&
    x <= x1 &&
    y >= y0 &&
    y <= y1
  );
}

function renderSelectionCount(selection, commitsToDisplay) {
  const selectedCommits = selection
    ? commitsToDisplay.filter((d) =>
        isCommitSelected(selection, d)
      )
    : [];

  const countElement = document.querySelector('#selection-count');

  countElement.textContent = `${
    selectedCommits.length || 'No'
  } commits selected`;

  return selectedCommits;
}

function renderLanguageBreakdown(selection, commitsToDisplay) {
  const selectedCommits = selection
    ? commitsToDisplay.filter((d) =>
        isCommitSelected(selection, d)
      )
    : [];

  const container = document.getElementById('language-breakdown');

  if (selectedCommits.length === 0) {
    container.innerHTML = '';
    return;
  }

  const lines = selectedCommits.flatMap((d) => d.lines);

  const breakdown = d3.rollup(
    lines,
    (v) => v.length,
    (d) => d.type
  );

  container.innerHTML = '';

  for (const [language, count] of breakdown) {
    const proportion = count / lines.length;
    const formatted = d3.format('.1~%')(proportion);

    container.innerHTML += `
      <dt>${language}</dt>
      <dd>${count} lines (${formatted})</dd>
    `;
  }
}

function renderScatterPlot(data, commitsToDisplay) {
  const width = 1000;
  const height = 600;

  const margin = {
    top: 10,
    right: 10,
    bottom: 30,
    left: 50,
  };

  const usableArea = {
    top: margin.top,
    right: width - margin.right,
    bottom: height - margin.bottom,
    left: margin.left,
    width: width - margin.left - margin.right,
    height: height - margin.top - margin.bottom,
  };

  svg = d3
    .select('#chart')
    .append('svg')
    .attr('viewBox', `0 0 ${width} ${height}`)
    .style('overflow', 'visible');

  xScale = d3
    .scaleTime()
    .domain(d3.extent(commits, (d) => d.datetime))
    .range([usableArea.left, usableArea.right])
    .nice();

  yScale = d3
    .scaleLinear()
    .domain([0, 24])
    .range([usableArea.bottom, usableArea.top]);

  const gridlines = svg
    .append('g')
    .attr('class', 'gridlines')
    .attr('transform', `translate(${usableArea.left}, 0)`);

  gridlines.call(
    d3.axisLeft(yScale)
      .tickFormat('')
      .tickSize(-usableArea.width)
  );

  const xAxis = d3.axisBottom(xScale).ticks(8);

  const yAxis = d3
    .axisLeft(yScale)
    .tickFormat(
      (d) => String(d % 24).padStart(2, '0') + ':00'
    );

  svg
    .append('g')
    .attr('class', 'x-axis')
    .attr('transform', `translate(0, ${usableArea.bottom})`)
    .call(xAxis);

  svg
    .append('g')
    .attr('class', 'y-axis')
    .attr('transform', `translate(${usableArea.left}, 0)`)
    .call(yAxis);

  const [minLines, maxLines] = d3.extent(
    commits,
    (d) => d.totalLines
  );

  rScale = d3
    .scaleSqrt()
    .domain([minLines || 0, maxLines || 1])
    .range([2, 30]);

  dots = svg.append('g').attr('class', 'dots');

  dots
    .selectAll('circle')
    .data(
      d3.sort(commitsToDisplay, (d) => -d.totalLines),
      (d) => d.id
    )
    .join('circle')
    .attr('cx', (d) => xScale(d.datetime))
    .attr('cy', (d) => yScale(d.hourFrac))
    .attr('r', (d) => rScale(d.totalLines))
    .attr('fill', 'steelblue')
    .style('fill-opacity', 0.7)
    .on('mouseenter', (event, commit) => {
      d3.select(event.currentTarget)
        .style('fill-opacity', 1);

      renderTooltipContent(commit);
      updateTooltipVisibility(true);
      updateTooltipPosition(event);
    })
    .on('mouseleave', (event) => {
      d3.select(event.currentTarget)
        .style('fill-opacity', 0.7);

      updateTooltipVisibility(false);
    });

  function brushed(event) {
    const selection = event.selection;

    dots
      .selectAll('circle')
      .classed('selected', (d) =>
        isCommitSelected(selection, d)
      );

    renderSelectionCount(selection, filteredCommits);

    renderLanguageBreakdown(selection, filteredCommits);
  }

  const brush = d3
    .brush()
    .extent([
      [usableArea.left, usableArea.top],
      [usableArea.right, usableArea.bottom],
    ])
    .on('start brush end', brushed);

  svg.call(brush);

  svg.selectAll('.dots, .overlay ~ *').raise();
}

function updateScatterPlot(commitsToDisplay) {
  if (!svg) return;

  const xAxis = d3.axisBottom(xScale).ticks(8);

  const xAxisGroup = svg.select('g.x-axis');

  xAxisGroup.selectAll('*').remove();
  xAxisGroup.call(xAxis);

  const sortedCommits = d3.sort(
    commitsToDisplay,
    (d) => -d.totalLines
  );

  dots
    .selectAll('circle')
    .data(sortedCommits, (d) => d.id)
    .join('circle')
    .attr('cx', (d) => xScale(d.datetime))
    .attr('cy', (d) => yScale(d.hourFrac))
    .attr('r', (d) => rScale(d.totalLines))
    .attr('fill', 'steelblue')
    .style('fill-opacity', 0.7)
    .on('mouseenter', (event, commit) => {
      d3.select(event.currentTarget)
        .style('fill-opacity', 1);

      renderTooltipContent(commit);
      updateTooltipVisibility(true);
      updateTooltipPosition(event);
    })
    .on('mouseleave', (event) => {
      d3.select(event.currentTarget)
        .style('fill-opacity', 0.7);

      updateTooltipVisibility(false);
    });

  renderSelectionCount(null, commitsToDisplay);
  renderLanguageBreakdown(null, commitsToDisplay);
}

function updateFileDisplay(commitsToDisplay) {
  const lines = commitsToDisplay.flatMap((d) => d.lines);

  const files = d3
    .groups(lines, (d) => d.file)
    .map(([name, lines]) => ({
      name,
      lines,
      type: lines[0]?.type || 'Other',
    }))
    .sort((a, b) => b.lines.length - a.lines.length);

  const filesContainer = d3
    .select('#files')
    .selectAll('div.file')
    .data(files, (d) => d.name)
    .join(
      (enter) => {
        const div = enter
          .append('div')
          .attr('class', 'file');

        div.append('dt').append('code');
        div.append('dd');

        return div;
      }
    );

  filesContainer
    .attr('style', (d) => `--color: ${colors(d.type)}`);

  filesContainer
    .select('dt > code')
    .text((d) => d.name);

  filesContainer
    .select('dt')
    .selectAll('small')
    .data((d) => [d])
    .join('small')
    .text((d) => `${d.lines.length} lines`);

  filesContainer
    .select('dd')
    .selectAll('div.loc')
    .data((d) => d.lines)
    .join('div')
    .attr('class', 'loc')
    .attr('title', (d) => `${d.type}: ${d.file}, line ${d.line}`);
}

function onTimeSliderChange() {
  const slider = document.getElementById('commit-progress');
  const timeElement = document.getElementById('commit-time');

  commitProgress = Number(slider.value);

  commitMaxTime = timeScale.invert(commitProgress);

  timeElement.dateTime = commitMaxTime.toISOString();

  timeElement.textContent = commitMaxTime.toLocaleString('en', {
    dateStyle: 'long',
    timeStyle: 'short',
  });

  filteredCommits = commits.filter(
    (d) => d.datetime <= commitMaxTime
  );

  updateScatterPlot(filteredCommits);

  renderCommitInfo(filteredCommits);

  updateFileDisplay(filteredCommits);
}

function renderCommitStory() {
  d3.select('#scatter-story')
    .selectAll('.step')
    .data(commits, (d) => d.id)
    .join('div')
    .attr('class', 'step')
    .html(
      (d, i) => `
        <p>
          On ${d.datetime.toLocaleString('en', {
            dateStyle: 'full',
            timeStyle: 'short',
          })},
          I made
          <a href="${d.url}" target="_blank"
             rel="noopener noreferrer">
            ${
              i > 0
                ? 'another glorious commit'
                : 'my first commit, and it was glorious'
            }
          </a>.
        </p>

        <p>
          I edited <strong>${d.totalLines}</strong>
          lines across
          <strong>
            ${
              d3.rollups(
                d.lines,
                (D) => D.length,
                (line) => line.file
              ).length
            }
          </strong>
          files.
        </p>

        <p>
          Then I looked over all I had made,
          and I saw that it was very good.
        </p>
      `
    );
}

function onStepEnter(response) {
  const commit = response.element.__data__;

  commitProgress = timeScale(commit.datetime);

  const slider = document.getElementById('commit-progress');

  slider.value = commitProgress;

  onTimeSliderChange();
}

function initializeScrollytelling() {
  renderCommitStory();

  const scroller = scrollama();

  scroller
    .setup({
      container: '#scrolly-1',
      step: '#scrolly-1 .step',
      offset: 0.5,
      progress: false,
    })
    .onStepEnter(onStepEnter);

  window.addEventListener('resize', scroller.resize);
}

renderCommitInfo(filteredCommits);

renderScatterPlot(data, filteredCommits);

updateFileDisplay(filteredCommits);

document
  .getElementById('commit-progress')
  .addEventListener('input', onTimeSliderChange);

onTimeSliderChange();

initializeScrollytelling();