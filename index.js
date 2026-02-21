const express = require("express");
const app = express();
app.use(express.json());

// Japanese Era definitions (start date, end date)
const eras = [
  { name: "令和", nameEn: "Reiwa", abbr: "R", start: "2019-05-01", end: null },
  { name: "平成", nameEn: "Heisei", abbr: "H", start: "1989-01-08", end: "2019-04-30" },
  { name: "昭和", nameEn: "Showa", abbr: "S", start: "1926-12-25", end: "1989-01-07" },
  { name: "大正", nameEn: "Taisho", abbr: "T", start: "1912-07-30", end: "1926-12-24" },
  { name: "明治", nameEn: "Meiji", abbr: "M", start: "1868-01-25", end: "1912-07-29" },
];

function parseDate(str) {
  const d = new Date(str + "T00:00:00+09:00");
  return isNaN(d) ? null : d;
}

function getEraStartYear(era) {
  return new Date(era.start + "T00:00:00+09:00").getFullYear();
}

// Seireki → Wareki
function toWareki(year, month, day) {
  let dateStr = null;
  if (month && day) {
    dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  for (const era of eras) {
    const startYear = getEraStartYear(era);
    if (dateStr) {
      const d = parseDate(dateStr);
      const s = parseDate(era.start);
      const e = era.end ? parseDate(era.end) : new Date("2099-12-31");
      if (d >= s && d <= e) {
        const eraYear = year - startYear + 1;
        return {
          era: era.name,
          eraEn: era.nameEn,
          abbr: era.abbr,
          year: eraYear,
          displayJa: `${era.name}${eraYear === 1 ? "元" : eraYear}年${month}月${day}日`,
          displayEn: `${era.nameEn} ${eraYear}, ${month}/${day}`,
          seireki: { year, month, day }
        };
      }
    } else {
      // Year only - find matching era
      if (year >= startYear && (!era.end || year <= new Date(era.end + "T00:00:00+09:00").getFullYear())) {
        const eraYear = year - startYear + 1;
        return {
          era: era.name,
          eraEn: era.nameEn,
          abbr: era.abbr,
          year: eraYear,
          displayJa: `${era.name}${eraYear === 1 ? "元" : eraYear}年`,
          displayEn: `${era.nameEn} ${eraYear}`,
          seireki: { year }
        };
      }
    }
  }
  return null;
}

// Wareki → Seireki
function toSeireki(eraInput, eraYear) {
  const input = eraInput.trim();
  const era = eras.find(e =>
    e.name === input || e.nameEn.toLowerCase() === input.toLowerCase() || e.abbr.toLowerCase() === input.toLowerCase()
  );
  if (!era) return null;

  const startYear = getEraStartYear(era);
  const year = startYear + (eraYear === 0 ? 0 : eraYear - 1);

  return {
    year,
    era: era.name,
    eraEn: era.nameEn,
    abbr: era.abbr,
    eraYear,
    displayJa: `西暦${year}年`,
    displayEn: `${year} AD`,
    wareki: { era: era.name, year: eraYear }
  };
}

// Parse natural language wareki: "令和3年", "R3", "Heisei 30"
function parseWarekiString(str) {
  str = str.trim();
  // "令和3年" or "令和元年"
  for (const era of eras) {
    const patterns = [
      new RegExp(`^${era.name}(元|\\d+)年?$`),
      new RegExp(`^${era.nameEn}\\s*(\\d+)$`, "i"),
      new RegExp(`^${era.abbr}(\\d+)$`, "i"),
    ];
    for (const pat of patterns) {
      const m = str.match(pat);
      if (m) {
        const y = m[1] === "元" ? 1 : parseInt(m[1]);
        return { era: era.name, year: y };
      }
    }
  }
  return null;
}

// List all eras
app.get("/eras", (req, res) => {
  res.json({
    eras: eras.map(e => ({
      name: e.name, nameEn: e.nameEn, abbr: e.abbr,
      start: e.start, end: e.end, current: e.end === null
    }))
  });
});

// Health check
app.get("/", (req, res) => {
  res.json({ status: "ok", service: "wareki-seireki-api" });
});

// POST: Convert
app.post("/convert", (req, res) => {
  try {
    const { direction, year, month, day, era, eraYear, text } = req.body;

    // Natural language parsing
    if (text) {
      // Try wareki string first
      const parsed = parseWarekiString(text);
      if (parsed) {
        const result = toSeireki(parsed.era, parsed.year);
        if (result) return res.json({ ...result, input: text, direction: "to_seireki" });
      }
      // Try as year number
      const yearNum = parseInt(text);
      if (!isNaN(yearNum) && yearNum > 1867) {
        const result = toWareki(yearNum);
        if (result) return res.json({ ...result, input: text, direction: "to_wareki" });
      }
      return res.status(400).json({ error: "Could not parse input text" });
    }

    if (direction === "to_wareki") {
      if (!year) return res.status(400).json({ error: "year is required" });
      const result = toWareki(parseInt(year), month ? parseInt(month) : null, day ? parseInt(day) : null);
      if (!result) return res.status(400).json({ error: "No matching era found" });
      return res.json({ ...result, direction: "to_wareki" });
    }

    if (direction === "to_seireki") {
      if (!era || eraYear === undefined) return res.status(400).json({ error: "era and eraYear are required" });
      const result = toSeireki(era, parseInt(eraYear));
      if (!result) return res.status(400).json({ error: "Invalid era name" });
      return res.json({ ...result, direction: "to_seireki" });
    }

    return res.status(400).json({ error: "Specify direction (to_wareki or to_seireki) or text for auto-detection" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET: Convert
app.get("/convert", (req, res) => {
  const { direction, year, month, day, era, eraYear, text } = req.query;
  // Delegate to same logic via fake body
  req.body = { direction, year, month, day, era, eraYear, text };
  app.handle(Object.assign({}, req, { method: "POST", body: req.body }), res);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Wareki-Seireki API running on port ${PORT}`));
