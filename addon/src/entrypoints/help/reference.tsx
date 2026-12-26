import {
  Mock,
  MockAccess,
  MockClean,
  MockDownload,
  MockDownloading,
  MockExport,
  MockField,
  MockGrab,
  MockHeader,
  MockPagePick,
  MockRecipe,
  MockRows,
  MockTidy,
  MockToolbar,
} from './mocks';
import { Code, Section, Split, Ui } from './parts';

/** "Start here" and the tour of the panel, control by control. */
export function Reference() {
  return (
    <>
      <Section
        id="start"
        title="Open the panel"
        lead="SiteJanitor lives in a panel beside the page. It only looks at a page after you ask it to."
      >
        <Split
          picture={
            <Mock caption="The SiteJanitor button in the browser toolbar, and the panel's header.">
              <MockToolbar />
              <MockHeader />
            </Mock>
          }
        >
          <ol className="h-steps">
            <li>Open the web page you want data from.</li>
            <li>
              Click the <Ui>SiteJanitor</Ui> button in the toolbar, or press <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>J</kbd>.
              If you cannot find the button, look in the Extensions menu (the puzzle piece) and pin it.
            </li>
            <li>The panel opens beside the page and shows the site it is looking at.</li>
          </ol>
          <p>The panel has three tabs:</p>
          <table>
            <tbody>
              <tr>
                <th>
                  <Ui>Extract data</Ui>
                </th>
                <td>Grab items, tidy them, add fields, export or publish.</td>
              </tr>
              <tr>
                <th>
                  <Ui>Clean page</Ui>
                </th>
                <td>Erase parts of the page and save a cleaned copy of its HTML.</td>
              </tr>
              <tr>
                <th>
                  <Ui>Sign-ins</Ui>
                </th>
                <td>Record how you sign in to a site, for a SiteJanitor server.</td>
              </tr>
            </tbody>
          </table>
          <p>
            The panel follows the tab in front. Go to another page and what you grabbed is applied there straight away,
            which is handy when going through several pages of one site.
          </p>
        </Split>
      </Section>

      <Section id="four-steps" title="The four steps" lead="Almost everything you do with SiteJanitor follows the same path.">
        <div className="h-cards">
          <a className="h-card" href="#grab">
            <span className="h-num">1</span>
            <b>Grab</b>
            <span>Click one item on the page. SiteJanitor finds the others like it.</span>
          </a>
          <a className="h-card" href="#tidy">
            <span className="h-num">2</span>
            <b>Tidy up</b>
            <span>Keep the rows you want, drop the rest, remove duplicates.</span>
          </a>
          <a className="h-card" href="#fields">
            <span className="h-num">3</span>
            <b>Add fields</b>
            <span>Optional. Give each row extra columns: a price, a date, an author.</span>
          </a>
          <a className="h-card" href="#export">
            <span className="h-num">4</span>
            <b>Export</b>
            <span>Copy or save as JSON, CSV or a plain list. Or publish to a server.</span>
          </a>
        </div>
        <p>
          New here? Read <a href="#ex-pdf-list">example 1</a>: it takes a minute and uses three clicks.
        </p>
      </Section>

      <Section
        id="access"
        title="Page access"
        lead="SiteJanitor has no access to any site until you allow it. The shield icon in the panel's header sets how."
      >
        <Split
          picture={
            <Mock caption="Behind the shield icon.">
              <MockAccess />
            </Mock>
          }
        >
          <table>
            <tbody>
              <tr>
                <th>Only when I click its toolbar button</th>
                <td>
                  The default. SiteJanitor sees a page only after you click its button while that page is open. On a page
                  it may not see, the panel says <em>Click the SiteJanitor button to start</em>.
                </td>
              </tr>
              <tr>
                <th>On every site, automatically</th>
                <td>
                  The browser asks you to confirm. After that the panel works on every page without a click. Useful when
                  working through many pages, and needed to record a sign-in that spans several pages.
                </td>
              </tr>
            </tbody>
          </table>
          <p>
            Some pages stay off limits whatever you choose: the browser&apos;s own pages, the add-on store and built-in
            viewers. This guide is one of them.
          </p>
        </Split>
      </Section>

      <Section id="grab" title="Grab" lead="Say what the items are. There are four ways, and all of them end up as a CSS selector.">
        <Split
          picture={
            <>
              <Mock caption="Step 1 in the panel.">
                <MockGrab on="pick" />
              </Mock>
              <Mock caption="On the page while you pick: an outline, and how many would be grabbed.">
                <MockPagePick label="24 like this · click to grab them" />
              </Mock>
            </>
          }
        >
          <h3>Pick something on the page</h3>
          <p>
            Click the button, then move the mouse over the page. The element under the mouse is outlined and everything
            that would be grabbed with it lights up. Click to grab. <kbd>Esc</kbd> on the page, or <Ui>Cancel</Ui> in the
            panel, stops picking. While you pick, the page itself does not react to clicks.
          </p>
          <p>
            If the group is not the one you meant, use <Ui>Fewer</Ui> and <Ui>More</Ui> above the rows. SiteJanitor has
            tried several ways of describing &quot;things like the one you clicked&quot;, from the narrowest group to the
            widest.
          </p>
          <p className="h-note">
            Click the whole thing you want as one row. For a product, click the card, not its title: the card holds the
            price and the picture too.
          </p>

          <h3>Grab all the…</h3>
          <p>
            One click each for <Ui>Links</Ui>, <Ui>Images</Ui>, <Ui>Headings</Ui>, <Ui>Paragraphs</Ui>,{' '}
            <Ui>List items</Ui> and <Ui>Table rows</Ui>.
          </p>

          <h3>Use a recipe</h3>
          <p>
            Recipes you saved for this site, or for every site, appear as chips. One click applies everything. See{' '}
            <a href="#recipes">Recipes</a>.
          </p>

          <h3>Use a CSS selector</h3>
          <p>
            For those who know CSS: open <Ui>Use a CSS selector</Ui>, type one such as <code>article h2 a</code>, and
            press <Ui>Grab</Ui>.
          </p>
        </Split>

        <h3>What a row holds</h3>
        <table>
          <thead>
            <tr>
              <th>Value</th>
              <th>Where it comes from</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>
                <code>text</code>
              </th>
              <td>
                The text you see in the item. For a table row, the cells joined with <code> | </code>. Without text: the
                image&apos;s description.
              </td>
            </tr>
            <tr>
              <th>
                <code>url</code>
              </th>
              <td>The link the item is or sits in, otherwise the first link inside it. Always a full address.</td>
            </tr>
            <tr>
              <th>
                <code>image</code>
              </th>
              <td>The item itself if it is an image, otherwise the first image inside it.</td>
            </tr>
          </tbody>
        </table>
        <p>
          Anything more specific is a <a href="#fields">field</a>.
        </p>
      </Section>

      <Section id="tidy" title="Tidy up" lead="Filter the rows by what they say or where they link.">
        <Split
          picture={
            <Mock caption="Keeps rows that mention a report, drops the drafts.">
              <MockTidy keep="report*2026" drop="draft" />
            </Mock>
          }
        >
          <table>
            <tbody>
              <tr>
                <th>
                  <Ui>Keep</Ui>
                </th>
                <td>Only rows that match stay.</td>
              </tr>
              <tr>
                <th>
                  <Ui>Drop</Ui>
                </th>
                <td>Rows that match go.</td>
              </tr>
              <tr>
                <th>
                  <Ui>No duplicates</Ui>
                </th>
                <td>
                  On by default. Two links to the same address, or two copies of the same picture, are shown once.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>Regex</Ui>
                </th>
                <td>Read Keep and Drop as regular expressions.</td>
              </tr>
            </tbody>
          </table>
          <p>
            A pattern is checked against the row&apos;s text, its link, its image address and every field. Upper and
            lower case do not matter.
          </p>
        </Split>
        <h3>Patterns that work</h3>
        <table>
          <thead>
            <tr>
              <th>You type</th>
              <th>Regex</th>
              <th>Matches rows that…</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>.pdf</code>
              </td>
              <td>off</td>
              <td>
                contain <code>.pdf</code> anywhere
              </td>
            </tr>
            <tr>
              <td>
                <code>report*2026</code>
              </td>
              <td>off</td>
              <td>
                contain <code>report</code> and, later, <code>2026</code>. <code>*</code> stands for anything.
              </td>
            </tr>
            <tr>
              <td>
                <code>\.pdf$</code>
              </td>
              <td>on</td>
              <td>
                end in <code>.pdf</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>\.(pdf|docx?)$</code>
              </td>
              <td>on</td>
              <td>end in .pdf, .doc or .docx</td>
            </tr>
            <tr>
              <td>
                <code>^https?://ads\.</code>
              </td>
              <td>on</td>
              <td>link to an address that starts with ads.</td>
            </tr>
          </tbody>
        </table>
      </Section>

      <Section id="rows" title="The row list" lead="Check what you have before you export it.">
        <Split
          picture={
            <Mock caption="Step 3 after a pick: the count, Fewer / More, and the rows.">
              <MockRows
                count={24}
                of={30}
                stepper
                addField
                rows={[
                  { text: 'Camp stove Trek 2 EUR 129,90 In stock', url: 'https://shop.example/p/1' },
                  { text: 'Sleeping bag Polar EUR 89,00 In stock', url: 'https://shop.example/p/2' },
                  { text: 'Tent Ridge 3 EUR 249,00 Sold out', url: 'https://shop.example/p/3' },
                ]}
              />
            </Mock>
          }
        >
          <table>
            <tbody>
              <tr>
                <th>Hover a row</th>
                <td>Highlights the item on the page.</td>
              </tr>
              <tr>
                <th>Click a row</th>
                <td>Scrolls the page to the item.</td>
              </tr>
              <tr>
                <th>✕ on a row</th>
                <td>
                  Removes that one row. <Ui>Put back</Ui> restores what you removed.
                </td>
              </tr>
              <tr>
                <th>Refresh icon</th>
                <td>Scans the page again, for pages that changed or loaded more.</td>
              </tr>
              <tr>
                <th>
                  <Ui>Erase these from the page</Ui>
                </th>
                <td>
                  Deletes the listed items from the page itself. Undo it under <a href="#clean">Clean page</a>.
                </td>
              </tr>
            </tbody>
          </table>
          <ul>
            <li>
              &quot;24 rows of 30&quot; means your filters removed six.
            </li>
            <li>
              Rows removed with ✕ are left out of this export only. They are not part of a saved recipe or a published
              API. To leave rows out for good, use <Ui>Drop</Ui>.
            </li>
            <li>
              The list draws the first 300 rows. <Ui>Copy</Ui> and <Ui>Save</Ui> always include all of them.
            </li>
          </ul>
        </Split>
      </Section>

      <Section
        id="fields"
        title="Fields"
        lead="A field adds one named value from inside each item. Every row gets it as an extra column."
      >
        <Split
          picture={
            <>
              <Mock caption="The form after clicking a price on the page.">
                <MockField name="price" pattern="(\d+[.,]\d+)" sample="129,90" />
              </Mock>
              <Mock caption="The rows with two fields.">
                <MockRows
                  count={24}
                  fields={['price', 'stock']}
                  addField
                  rows={[
                    {
                      text: 'Camp stove Trek 2 EUR 129,90 In stock',
                      url: 'https://shop.example/p/1',
                      fields: { price: '129,90', stock: 'In stock' },
                    },
                    {
                      text: 'Gift card',
                      url: 'https://shop.example/p/9',
                      fields: { price: '', stock: 'In stock' },
                    },
                  ]}
                />
              </Mock>
            </>
          }
        >
          <ol className="h-steps">
            <li>
              Click <Ui>Add a field, like a price or a date</Ui> above the rows. The grabbed items stay outlined.
            </li>
            <li>Click the value inside one of the outlined items.</li>
            <li>
              Give it a name and press <Ui>Add field</Ui>.
            </li>
          </ol>
          <table>
            <tbody>
              <tr>
                <th>
                  <Ui>Field name</Ui>
                </th>
                <td>
                  The column name: small letters, digits and <code>_</code>, starting with a letter. <code>text</code>,{' '}
                  <code>url</code>, <code>image</code>, <code>file</code>, <code>key</code> and <code>id</code> are
                  taken.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>Take</Ui>
                </th>
                <td>
                  The element&apos;s text, its link, its image, its HTML, or one of its attributes. An attribute is the
                  way to values you cannot see: the exact time in the <code>datetime</code> of a date, a number in{' '}
                  <code>data-price</code>.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>Only part</Ui>
                </th>
                <td>
                  An optional regular expression. The first group in brackets is kept, or the whole match when there are
                  no brackets.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>Where inside the item</Ui>
                </th>
                <td>The CSS selector that finds the value in each item. Filled in from your click.</td>
              </tr>
            </tbody>
          </table>
          <p>
            The line <em>In the item you clicked: …</em> shows what the field gives, so you can adjust it before saving.
            An item that does not have the value gets an empty one, shown as <code>—</code>. Click a field&apos;s chip to
            change it. A recipe can have up to 20 fields.
          </p>
        </Split>

        <h3>Useful &quot;Only part&quot; patterns</h3>
        <table>
          <thead>
            <tr>
              <th>The item says</th>
              <th>Only part</th>
              <th>The field holds</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>EUR 129,90</td>
              <td>
                <code>(\d+[.,]\d+)</code>
              </td>
              <td>129,90</td>
            </tr>
            <tr>
              <td>Posted on 12 December 2026 by Ana</td>
              <td>
                <code>on (.+) by</code>
              </td>
              <td>12 December 2026</td>
            </tr>
            <tr>
              <td>Posted on 12 December 2026 by Ana</td>
              <td>
                <code>by (.+)</code>
              </td>
              <td>Ana</td>
            </tr>
            <tr>
              <td>Article no. A-20417</td>
              <td>
                <code>[A-Z]-\d+</code>
              </td>
              <td>A-20417</td>
            </tr>
            <tr>
              <td>37 reviews</td>
              <td>
                <code>\d+</code>
              </td>
              <td>37</td>
            </tr>
          </tbody>
        </table>
        <p className="h-note">
          Starting a new pick, a &quot;grab all&quot; button or a new CSS selector clears the fields, because they
          belonged to the old items. <Ui>Fewer</Ui> and <Ui>More</Ui> keep them.
        </p>
      </Section>

      <Section id="export" title="Export" lead="The bar at the bottom of the panel exports the rows that are left.">
        <Split
          picture={
            <Mock caption="Choose a format, then copy or save.">
              <MockExport format="CSV" />
            </Mock>
          }
        >
          <table>
            <tbody>
              <tr>
                <th>
                  <Ui>JSON</Ui>
                </th>
                <td>For programs. The rows, plus the page address, its title and the time.</td>
              </tr>
              <tr>
                <th>
                  <Ui>CSV</Ui>
                </th>
                <td>For spreadsheets. A header line, then one line per row.</td>
              </tr>
              <tr>
                <th>
                  <Ui>List</Ui>
                </th>
                <td>One value per line: the row&apos;s link, or its image, or its text. For download tools.</td>
              </tr>
            </tbody>
          </table>
          <p>
            <Ui>Copy</Ui> puts it on the clipboard. <Ui>Save</Ui> writes a file into <code>Downloads/SiteJanitor/</code>,
            named after the site and the time, for example <code>shop.example-20261226-143007.csv</code>. An existing
            file is never overwritten.
          </p>
          <p>The columns are the built-in ones that hold something, then every field.</p>
        </Split>
        <h3>What the formats look like</h3>
        <div className="h-columns">
          <div>
            <b>CSV</b>
            <Code>{`text,url,price,stock
Camp stove Trek 2,https://shop.example/p/1,"129,90",In stock
Sleeping bag Polar,https://shop.example/p/2,"89,00",In stock`}</Code>
          </div>
          <div>
            <b>List</b>
            <Code>{`https://shop.example/p/1
https://shop.example/p/2`}</Code>
          </div>
        </div>
        <b>JSON</b>
        <Code>{`{
  "page": "https://shop.example/gear",
  "title": "Outdoor gear",
  "extractedAt": "2026-12-26T13:30:07.000Z",
  "selector": "li.product",
  "count": 2,
  "rows": [
    { "text": "Camp stove Trek 2", "url": "https://shop.example/p/1", "price": "129,90", "stock": "In stock" },
    { "text": "Sleeping bag Polar", "url": "https://shop.example/p/2", "price": "89,00", "stock": "In stock" }
  ]
}`}</Code>
      </Section>

      <Section
        id="download"
        title="Download the files"
        lead="When the rows point to files (PDFs, videos, pictures), the panel can fetch them all as a queue, so you do not click each one."
      >
        <Split
          picture={
            <>
              <Mock caption="Set up: where to save, how many at a time, how to name the files.">
                <MockDownload folder="Reports/Council 2026" mode="A few at a time" files={40} first="minutes-12-12.pdf" />
              </Mock>
              <Mock caption="While it runs. You can close the panel; the queue carries on.">
                <MockDownloading
                  saved={2}
                  total={40}
                  items={[
                    ['minutes-12-12.pdf', 'done'],
                    ['budget-2027.pdf', 'done'],
                    ['report-roads.pdf', 'active', '3.1 MB of 8.4 MB'],
                    ['report-parks.pdf', 'active', '0.9 MB of 2.2 MB'],
                    ['report-water.pdf', 'active', 'Downloading…'],
                    ['annex-a.pdf', 'waiting'],
                    ['annex-b.pdf', 'waiting'],
                  ]}
                />
              </Mock>
            </>
          }
        >
          <p>
            The <Ui>Download the files</Ui> card appears under the row list as soon as the rows hold web addresses.
            Grab and tidy first: the queue takes exactly the rows that are left, in list order. Click <Ui>Set up</Ui>.
          </p>
          <table>
            <tbody>
              <tr>
                <th>
                  <Ui>Files</Ui>
                </th>
                <td>
                  Shown when the rows hold more than one kind of address: the links, the images, or a field that holds
                  addresses.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>Save into</Ui>
                </th>
                <td>
                  A folder <em>inside your browser&apos;s Downloads folder</em>, such as <code>Videos/Course 1</code>.
                  It is made if it does not exist. Leave it empty to save straight into Downloads. Your last choice is
                  remembered.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>All at once</Ui>
                </th>
                <td>Every file starts right away. Good for a handful of small files.</td>
              </tr>
              <tr>
                <th>
                  <Ui>A few at a time</Ui>
                </th>
                <td>2 to 10 files at the same time. When one is finished the next one starts.</td>
              </tr>
              <tr>
                <th>
                  <Ui>One by one</Ui>
                </th>
                <td>One file after the other, in list order. Slowest, and kindest to the site.</td>
              </tr>
              <tr>
                <th>
                  <Ui>File names</Ui>
                </th>
                <td>
                  <Ui>As on the site</Ui> uses the name in the address. <Ui>From the row&apos;s text</Ui> uses what the
                  row says, with the file type from the address. <Ui>Numbered, in list order</Ui> puts 01, 02, … in
                  front, so the files sort like the list.
                </td>
              </tr>
            </tbody>
          </table>
          <p>
            While the queue runs you see every file with its state. <Ui>Pause</Ui> lets the files under way finish and
            starts no new ones. <Ui>Stop</Ui> cancels what is under way and leaves the rest out. When the queue is
            through, <Ui>Try … again</Ui> fetches the files that failed or were left out, and{' '}
            <Ui>Show the folder</Ui> opens the folder.
          </p>
        </Split>
        <h3>Good to know</h3>
        <ul>
          <li>
            <b>The folder is always inside Downloads.</b> Browsers do not let an add-on save anywhere else, and do not
            let it show a folder chooser. To save on another disk, change the Downloads folder in your browser&apos;s
            settings, or move the folder afterwards.
          </li>
          <li>
            <b>The queue fetches whatever the address gives.</b> A link to a web page is saved as a web page. Filter
            first, for example <code>.pdf</code> or <code>.mp4</code> in <Ui>Keep</Ui>.
          </li>
          <li>
            <b>Only real file addresses work.</b> Videos on streaming sites are not single files and cannot be fetched
            this way. A video that the page plays from a plain file can: add a field that takes the{' '}
            <code>src</code> attribute of the <code>video</code> element, then choose that field under <Ui>Files</Ui>.
          </li>
          <li>
            <b>Signed-in pages work</b> as far as your browser is signed in: the files are fetched by the browser
            itself, with its cookies.
          </li>
          <li>
            A file that already exists is not overwritten: the new one gets a number, as in{' '}
            <code>report (1).pdf</code>. One queue runs at a time, and it ends when the browser is closed.
          </li>
        </ul>
      </Section>

      <Section id="recipes" title="Recipes" lead="A recipe remembers what you grabbed, its fields and how you tidied it.">
        <Split
          picture={
            <Mock caption="Saving a recipe that is offered on every site.">
              <MockRecipe name="Links: .pdf" everywhere />
            </Mock>
          }
        >
          <ol className="h-steps">
            <li>Set up the grab once: the items, the fields, Keep and Drop.</li>
            <li>
              Click <Ui>Save as recipe</Ui> under the rows and give it a name.
            </li>
            <li>
              Tick <Ui>Offer on every site</Ui> for general recipes such as &quot;all PDF links&quot;. Leave it off for
              recipes that only fit this site.
            </li>
          </ol>
          <p>
            Saved recipes appear as chips under <em>or use a recipe</em> on the sites they belong to. The ✕ on a chip
            deletes the recipe. Recipes are kept in this browser only.
          </p>
        </Split>
      </Section>

      <Section
        id="clean"
        title="Clean page"
        lead="Remove what you do not want from a page, and save a copy of its HTML without the clutter."
      >
        <Split
          picture={
            <Mock caption="The Clean page tab.">
              <MockClean erased={3} />
            </Mock>
          }
        >
          <h3>Erase what you don&apos;t want</h3>
          <p>
            Click <Ui>Erase by clicking</Ui>, then click anything on the page: a banner, a sidebar, an advert. Each click
            removes one element. Press <kbd>Esc</kbd> on the page or <Ui>Done</Ui> in the panel to stop.{' '}
            <Ui>Undo</Ui> brings back the last thing you erased, <Ui>Undo all</Ui> everything.
          </p>
          <p>Only your view of the page changes. Reloading it brings everything back.</p>

          <h3>Save a clean copy</h3>
          <p>Choose what to leave out of the saved HTML:</p>
          <table>
            <tbody>
              <tr>
                <th>Scripts</th>
                <td>Programs in the page, and anything that would run when clicked. On to start with.</td>
              </tr>
              <tr>
                <th>Comments</th>
                <td>Notes in the HTML that readers never see. On to start with.</td>
              </tr>
              <tr>
                <th>Embedded frames</th>
                <td>Other pages shown inside this one: videos, maps, adverts. On to start with.</td>
              </tr>
              <tr>
                <th>Styling (CSS)</th>
                <td>Colours, fonts and layout. Tick it if you only want the content.</td>
              </tr>
              <tr>
                <th>Images and media</th>
                <td>Pictures, video and sound.</td>
              </tr>
              <tr>
                <th>Hidden elements</th>
                <td>Parts of the page that are not shown, such as closed menus.</td>
              </tr>
            </tbody>
          </table>
          <p>
            <Ui>Turn relative links into full addresses</Ui> makes links work in the saved file, away from the site. The
            panel shows how much smaller the copy is. <Ui>Copy</Ui> and <Ui>Save</Ui> give you the clean HTML.
          </p>
        </Split>
      </Section>
    </>
  );
}
