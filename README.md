# Company Filing Story

A single-page static site that turns raw Indian company filing JSON into a clear, readable story: summary verdict, headline figures, revenue and profit/loss bar charts, a year-by-year timeline, and transparent data notes linking every correction back to its filing ID.

Built with plain HTML, CSS, and JavaScript (ES modules). No frameworks, build step, external fonts, or backend.

## Live link

Add your GitHub Pages URL after deploying, for example:
`https://okfindme.github.io/filing-story/`


## License & Usage

This project is provided publicly for assessment and
evaluation purposes only.

All rights are reserved by the author. Commercial use,
redistribution, modification, or reuse of this project's
source code requires prior written permission.

See the [LICENSE](LICENSE) file for details.


## What the page does

- **Summary first:** A plain-English 2–3 sentence verdict starting from the first full financial year (skipping an incorporation part-year), naming up to three loss years, and calling out missing accounts years.
- **Key figures:** Latest revenue, latest profit (labelled *"Money made after costs"*), and year-on-year revenue change.
- **Two hand-built SVG bar charts:** Separate Revenue and Profit/Loss charts showing every financial year from first to last, missing-year gaps labelled **No data**, loss bars extending below the zero line, clickable markers for corrected/revised figures, always-visible value labels, and a **View as table** toggle.
- **Timeline:** Oldest financial year first (April–March), showing the latest 8 years by default with a **Show earlier years** button. Every event includes its filing ID and filed date.
- **Data notes:** Lists every duplicate merged, revision applied, unit fix, flagged jump, loan date conflict, skipped record, and gap.
- **Try another file:** Paste JSON, pick a `.json` file, or reset to the sample dataset. Everything runs in the browser and is never uploaded.

## How to run locally

Because the app uses ES modules and `fetch('./data/sample.json')`, opening `index.html` directly from disk will not load the modules. Serve the folder over HTTP instead:

```bash
python -m http.server
```

Then open `http://localhost:8000`.

To run the unit tests (requires Node.js 18+):

```bash
node --test
```

## How each data problem is handled

| Problem | Handling |
|---|---|
| Date format mix (`YYYY-MM-DD`, `DD/MM/YYYY`) | Normalised to `YYYY-MM-DD`; impossible calendar dates (e.g. `2021-02-29`) are rejected and noted. |
| Unknown money unit | Revenue and profit are left blank instead of guessed, and flagged in data notes. |
| Missing numbers | Kept blank (`null`), never replaced with `0`. |
| Duplicate filing (same ID, identical after normalising) | Merged into one copy and noted (e.g. `S1081`). |
| Conflicting duplicate (same ID, different content) | Uses the latest filed copy and warns to verify. |
| Revised accounts (same FY, different filing IDs) | Uses the latest filed copy and records old values, new values, and deltas (e.g. `S1166` → `S1171`). |
| Likely wrong unit | Compares each year's revenue against its nearest earlier and later neighbours. Triggers only if it is over 20× smaller or larger than both. If exactly one other unit (`rupees`, `lakhs`, `crores`) puts it within 3× of both neighbours, both revenue and profit are corrected and labelled (e.g. `S1239`). Otherwise, or with only one neighbour, it warns without changing the value. |
| Loan repaid before registered | Matching lender and amount with repayment dated earlier than registration are both flagged; neither date is changed. |
| Missing accounts year | Left blank on charts and timeline and listed in data notes (e.g. `2020-21`). |
| Missing annual returns | Grouped into a single note listing missing financial years between the first and last accounts year. |
| Bad records / unknown forms / missing company name | Bad records are skipped and listed; unknown forms show as `Other filing: {form}.`; missing company names display `Unnamed company`. |
| Untrusted text / HTML tags | All file content is rendered via `textContent` / SVG DOM APIs, never `innerHTML`. |

## Assumptions and known limits

- **Visitor input** (`Try another file`) was added so empty, malformed, oversized, single-record, and multi-decade datasets can be tested directly in the browser.
- Input limits are **2 MB** or **5,000 filings**.
- English only, light theme only, system font stack.
- For edge years (first or last year with accounts), a unit mistake cannot be safely inferred from a single neighbour, so it is flagged without modifying figures.
- Loan date conflict matching relies on exact normalised lender name and exact rupee amount.

## Deploy to GitHub Pages

1. Push this folder to a public GitHub repository with `index.html` at the repository root.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, and save.
4. Once published, test the live URL on a phone in a private browser window.

Student project. Not affiliated with FileSure.
