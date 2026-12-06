const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const { chromium } = require(process.env.NATEA_PLAYWRIGHT || "playwright");
const root = path.resolve(__dirname, "../../..");
const prefix = "/natea-digitimes-2026/";
const mime = {".html":"text/html", ".css":"text/css", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".jpg":"image/jpeg", ".png":"image/png", ".svg":"image/svg+xml"};
const server = http.createServer((request, response) => {
  let pathname = new URL(request.url, "http://localhost").pathname;
  if (pathname.endsWith("/")) pathname += "index.html";
  const file = path.resolve(root, "." + pathname);
  if (!file.startsWith(root + path.sep) || !mime[path.extname(file)]) return response.writeHead(404).end();
  fs.readFile(file, (error, body) => {
    if (error) return response.writeHead(404).end();
    response.writeHead(200, {"Content-Type": mime[path.extname(file)] + ([".html", ".css", ".js", ".mjs", ".json"].includes(path.extname(file)) ? "; charset=utf-8" : "")});
    response.end(body);
  });
});

async function run() {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}${prefix}`;
  const browser = await chromium.launch({
    executablePath: process.env.NATEA_BROWSER || undefined,
    headless: true,
  });
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base);
    await page.getByRole("link", {name:"Networking", exact:true}).click();
    await page.getByRole("heading", {name:"NATEA Seattle Networking & Community Hub"}).waitFor();
    await page.locator("#featured-grid article").first().waitFor();
    assert.equal(await page.locator("#community").isVisible(), false);
    await page.getByRole("link", {name:"Event home"}).click();
    assert.equal(page.url(), base);
    const live = JSON.parse(fs.readFileSync(path.join(root, prefix, "data/public/networking.json"), "utf8"));
    const ai = "Artificial Intelligence & Machine Learning";
    const hardware = "Semiconductors & Hardware";
    const synthetic = {
      ...live,
      attendees:[
        {id:"a",display_name:"Avery Fixture",name_aliases:["測試"],organization:"Sample Labs",professional_title:"Engineer",professional_summary:"Works on test systems.",industry_categories:[ai,hardware],expertise_tags:["Integrated circuits"],networking_interests:["Mentorship"],career_stage:"Professional",linkedin_url:"https://www.linkedin.com/in/example/",available_on_site:true},
        {id:"b",display_name:"Blair Fixture",organization:"Example Research",industry_categories:[hardware],career_stage:"Academic & Researcher",available_on_site:false},
      ],
      featured:[
        {id:"c",display_name:"Casey Fixture",organization:"Sample Labs",event_roles:["Vice President"],featured:true,industry_categories:[ai],available_on_site:false},
      ],
    };
    await page.route("**/data/public/networking.json", route => route.fulfill({json:synthetic}));
    await page.goto(base + "networking/");
    await page.getByText("3 profiles", {exact:true}).waitFor();
    await page.locator("#search").fill("Casey Fixture");
    await page.locator("#featured-grid").getByRole("heading", {name:"Casey Fixture"}).waitFor();
    assert.equal(await page.locator("#community").isVisible(), false);
    await page.locator("#search").fill("");
    await page.locator("#directory-grid").getByRole("link", {name:"Request an Introduction"}).waitFor();
    assert.equal(await page.locator("main section").nth(1).getAttribute("id"), "directory");
    await page.locator("#directory-grid").getByText("Academic & Researcher", {exact:true}).waitFor();
    const directory = page.locator("#directory-grid");
    await page.locator("#search").fill("測試");
    assert.equal(await directory.locator("article").count(), 1);
    await page.getByRole("button", {name:"Clear Filters"}).click();
    await page.locator("#filters summary").getByText("Professional background", {exact:true}).click();
    await page.locator("#filters").getByLabel(ai, {exact:true}).check();
    assert.equal(await directory.locator("article").count(), 1);
    await page.locator("#filters").getByLabel(hardware, {exact:true}).check();
    assert.equal(await directory.locator("article").count(), 2);
    await page.locator("#filters summary").getByText("Expertise", {exact:true}).click();
    await page.locator("#filters").getByLabel("Integrated circuits", {exact:true}).check();
    assert.equal(await directory.locator("article").count(), 1);
    await page.locator("#filters").getByLabel("Integrated circuits", {exact:true}).uncheck();
    await page.getByText("Sort profiles", {exact:true}).click();
    await page.locator("#sort").selectOption("organization");
    assert.match(await directory.locator("article").first().textContent(), /Blair Fixture/);
    await directory.getByText("Professional summary").click();
    await directory.getByText("Works on test systems.").waitFor();
    assert.equal(await directory.getByRole("link", {name:"Connect on LinkedIn"}).getAttribute("href"), "https://www.linkedin.com/in/example/");
    await directory.getByRole("button", {name:"Save profile for Avery Fixture"}).click();
    await page.locator("#saved-grid textarea").fill("Discuss sample research");
    await page.reload();
    await page.locator("#saved-grid textarea").waitFor();
    assert.equal(await page.locator("#saved-grid textarea").inputValue(), "Discuss sample research");
    await page.locator("#saved-search").fill("unmatched");
    await page.getByText("No saved profiles match").waitFor();
    await page.locator("#saved-search").fill("");
    const download = page.waitForEvent("download");
    await page.getByRole("button", {name:"Export list"}).click();
    assert.equal((await download).suggestedFilename(), "my-networking-list.txt");
    await page.getByText("Choose industries and topics").click();
    await page.locator("#interests").getByLabel(ai, {exact:true}).check();
    assert.equal(await page.locator("#recommendation-grid article").count(), 1);
    assert.match(await page.locator("#recommendation-grid").textContent(), /Relevant expertise or industry/);
    await page.locator("#charts").getByRole("heading", {name:"Industries"}).waitFor();
    assert.equal(await page.locator("#charts button").count(), 0);
    await page.locator("#map").getByRole("button", {name:"Avery Fixture"}).press("Enter");
    await page.getByRole("dialog").getByRole("heading", {name:"Avery Fixture"}).waitFor();
    await page.getByRole("button", {name:"Close profile"}).click();
    await page.locator("#map-organization").selectOption("Example Research");
    assert.equal(await page.locator("#map").getByRole("button", {name:"Avery Fixture"}).count(), 0);
    await page.getByRole("button", {name:"Zoom in"}).click();
    await page.getByRole("button", {name:"Reset View"}).click();
    assert.equal(await page.locator("#map").getByRole("button", {name:"Avery Fixture"}).count(), 1);
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({width,height:900});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const folder = process.env.NATEA_SCREENSHOTS;
      if (folder) {
        fs.mkdirSync(folder, {recursive:true});
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({path:path.join(folder, `networking-${width}.jpg`),fullPage:true,quality:78});
      }
    }
    page.once("dialog", confirm => confirm.accept());
    await page.getByRole("button", {name:"Clear list"}).click();
    await page.getByText("Your saved list is cleared.").waitFor();
    assert.deepEqual(errors, []);
    console.log("Browser checks passed at 1440, 768, and 390 px.");
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
