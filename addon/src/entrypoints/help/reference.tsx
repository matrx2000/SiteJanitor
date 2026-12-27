import {
  Mock,
  MockAccess,
  MockAssistant,
  MockDockBar,
  MockClean,
  MockDownload,
  MockDownloading,
  MockExport,
  MockField,
  MockGrab,
  MockHeader,
  MockModel,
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
          <p>The panel has four tabs:</p>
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
              <tr>
                <th>
                  <Ui>Settings</Ui>
                </th>
                <td>
                  What the assistant may do <a href="#assistant-settings">without asking</a>, the search engine it uses,
                  the temperature of its model, and which pages SiteJanitor may see.
                </td>
              </tr>
            </tbody>
          </table>
          <p>
            To the right of the open tab, whichever one it is, is the <a href="#assistant">Assistant</a>: say in plain
            words what you want from the page, to a language model on your own computer, and watch the rows change beside
            it. Click its bar to hide it, and the strip at the panel&apos;s right edge to show it again; drag the line
            between the two to give it more or less room. Make the panel wider for both to have room: in a narrow panel
            the assistant takes the place of the open tab while it shows.
          </p>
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

          <h3>Stop the page&apos;s JavaScript</h3>
          <p>
            <Ui>Stop JavaScript on this page</Ui> is for pages that will not leave you alone: pop-ups that come back,
            right-click or copying that is blocked, a page that refreshes or moves by itself. The page&apos;s timers are
            cancelled, clicks and keys no longer reach its code, and the code written into its HTML is taken out. Links,
            typing, scrolling and copying go on working; buttons and menus that are made with JavaScript do not. It
            cannot be undone: reload the page to bring the JavaScript back.
          </p>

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

      <Section
        id="assistant"
        title="Assistant"
        lead="Say what you want from the page in plain words. A language model on your own computer looks at the page and sets up the panel for you."
      >
        <Split
          picture={
            <Mock caption="Connecting a model that runs in Ollama on the same computer.">
              <MockDockBar />
              <MockModel />
            </Mock>
          }
        >
          <h3>What you need</h3>
          <p>
            SiteJanitor has no model built in and uses no service on the internet. You point it at a model program on
            your own computer:
          </p>
          <table>
            <tbody>
              <tr>
                <th>Ollama</th>
                <td>
                  <code>http://localhost:11434</code>. Download a model first: <code>ollama pull</code> and its name.
                </td>
              </tr>
              <tr>
                <th>LM Studio</th>
                <td>
                  <code>http://localhost:1234</code>. Load a model and start its local server.
                </td>
              </tr>
              <tr>
                <th>llama.cpp</th>
                <td>
                  <code>http://localhost:8080</code>, the address of <code>llama-server</code>.
                </td>
              </tr>
            </tbody>
          </table>
          <p>
            Choose a model that can use tools; most recent ones can. A larger model makes fewer mistakes with selectors.
          </p>

          <h3>Connect a model</h3>
          <ol className="h-steps">
            <li>
              Go to the <Ui>Assistant</Ui>, to the right of the tabs, and enter the <Ui>Address</Ui> of your model program. An{' '}
              <Ui>API key</Ui> is only needed for a server that asks for one.
            </li>
            <li>
              Press <Ui>Connect</Ui>. If the browser asks whether SiteJanitor may reach that address, allow it. The line
              above the button says whether the address is on your own computer, on your network or on the internet.
            </li>
            <li>
              Choose the <Ui>Model</Ui>. Leave <Ui>Context</Ui> on <em>Ask the server</em>; for a program that does not
              say, choose the size the model is loaded with.
            </li>
            <li>
              Press <Ui>Use this model</Ui>. To change it later, click the model&apos;s name under the message box.
            </li>
          </ol>
        </Split>

        <Split
          picture={
            <Mock caption="The assistant looked at the page, selected the products and added three fields.">
              <MockAssistant
                ask="All the products with their name, price and rating"
                steps={['Looked over the page', 'Selected 12 items with article.product', 'Set 3 fields: name, price, rating']}
                answer={
                  <p>
                    You now have 12 products with their name, price and rating. One of them, the water filter, has no
                    rating on the page.
                  </p>
                }
                sees={{ rows: 12, fields: 3, findings: 1 }}
              />
            </Mock>
          }
        >
          <h3>Talk to it</h3>
          <p>
            Type what you want and press <kbd>Enter</kbd> (<kbd>Shift</kbd> <kbd>Enter</kbd> starts a new line). Each
            thing the assistant does appears as a line you can open, and shows up in the panel straight away: the{' '}
            <Ui>Extract data</Ui> tab holds what it set up, and you can change it there yourself. <Ui>Stop</Ui>{' '}
            interrupts it, <Ui>New chat</Ui> starts over.
          </p>
          <p>
            The strip at the top says what the assistant is told with every message: how many rows and fields there are,
            and what SiteJanitor itself found wrong with them (a field that is empty in some rows, items inside other
            items, duplicates, a pattern that is not valid). So &quot;this&quot; and &quot;these&quot; mean your
            selection. Things to say:
          </p>
          <ul>
            <li>&quot;Get me the main list on this page, with its details as fields.&quot;</li>
            <li>&quot;Is anything wrong with my selection?&quot;</li>
            <li>&quot;The rating has a star in front of it. I only want the number.&quot;</li>
            <li>&quot;Keep only the rows that link to a PDF.&quot;</li>
            <li>&quot;Remove the cookie bar and the banner at the top.&quot;</li>
            <li>&quot;Show me where the delivery costs are on this page.&quot;</li>
            <li>&quot;Go to the next page and tell me what is new there.&quot;</li>
            <li>&quot;Search the internet for reviews of this tent.&quot;</li>
          </ul>
          <table>
            <tbody>
              <tr>
                <th>It can</th>
                <td>
                  Look at the page and at your selection, try selectors out, select items, add and change fields, set{' '}
                  <Ui>Keep</Ui> and <Ui>Drop</Ui>, read the rows, erase parts of the page and bring them back. It can
                  also change the page itself for this visit: edit its HTML (each edit can be taken back), look at its
                  scripts, stop its JavaScript, and run code of its own inside the page.
                </td>
              </tr>
              <tr>
                <th>It cannot</th>
                <td>
                  Copy or save an export, download files, save a recipe, publish or use a sign-in. It tells you which
                  button to press. Everything it does can be seen in the panel.
                </td>
              </tr>
              <tr>
                <th>Mouse and keyboard</th>
                <td>
                  The assistant has a cursor of its own on the page: a teal arrow that glides to where it goes, so that
                  you can follow it. It points at what it means, with a ring around it, scrolls and goes back a page
                  without asking. The page does not jump either: it glides to where the assistant scrolls it, by a
                  window&apos;s height, by a number of pixels, or straight to an element. Before it clicks, types or
                  presses a key (also a combination such as <code>Ctrl+A</code> or <code>Shift+Tab</code>), the arrow is
                  already where it would act and you choose <Ui>Allow</Ui>,{' '}
                  <Ui>Allow, and don&apos;t ask again in this chat</Ui> (for that site) or <Ui>Don&apos;t allow</Ui>. It
                  acts as you, with everything you are signed in to there. It reaches what is inside components that keep
                  their inside to themselves (many cookie banners) and inside frames of the same site, but not a frame
                  that shows another site. What the browser itself does on a key combination (the find bar, pasting, a
                  new tab) cannot be set off from a page. It never types into a password field. Your browser may then ask to let SiteJanitor see the site: without that, the
                  assistant loses the page as soon as a click opens another one.
                </td>
              </tr>
              <tr>
                <th>Screenshots</th>
                <td>
                  A model that takes pictures can look at the page as you see it. The picture is of the web page in the
                  tab only: not of the browser&apos;s toolbars, this panel, other tabs or your desktop. It goes to the
                  model you connected and nowhere else. Browsers allow such a picture only on a page where you clicked
                  the SiteJanitor button, or when you chose <Ui>On every site, automatically</Ui> under the shield: choose that when
                  the assistant is to look at pages it opens itself.
                </td>
              </tr>
              <tr>
                <th>Search and new tabs</th>
                <td>
                  For what the page does not hold, the assistant can search the internet (with the{' '}
                  <a href="#assistant-settings">search engine you chose</a>) or open an address in a new tab, and carries
                  on there. You are shown the search words or the address and asked every
                  time: <Ui>Search</Ui> or <Ui>Open it</Ui>. There is no &quot;don&apos;t ask again&quot; for these.
                </td>
              </tr>
              <tr>
                <th>Other tabs meanwhile</th>
                <td>
                  While the assistant works on a message, the panel stays on its tab. Go to another tab and use it: the
                  assistant carries on in its own, a tab it opens stays behind yours, and a note in the conversation
                  has <Ui>Show its tab</Ui>. Its cursor and the gliding are drawn only while its tab is in front, and a
                  screenshot needs the tab in front. With the answer, the panel is on the tab in front again.
                </td>
              </tr>
              <tr>
                <th>Research</th>
                <td>
                  The globe button beside the paperclip answers a question from many pages: several searches, the best
                  pages read in the background, and a report with its sources. See{' '}
                  <a href="#assistant-research">Research on the internet</a>.
                </td>
              </tr>
              <tr>
                <th>Code on the page</th>
                <td>
                  Before the assistant runs code inside the page, you are shown the code and choose <Ui>Run it</Ui> or{' '}
                  <Ui>Don&apos;t run</Ui>. It runs as the page itself, with everything you are signed in to there, so
                  read it first. Some sites forbid added code: there it is not run, and the assistant says so.
                  Reloading the page undoes what code changed.
                </td>
              </tr>
            </tbody>
          </table>
        </Split>

        <Split
          picture={
            <Mock caption="A screenshot waiting to be sent, and a conversation that was summarised to make room.">
              <MockAssistant
                ask="Which of these is the cheapest?"
                steps={['Read rows 1–12']}
                answer={<p>The gas cartridge, at EUR 6,90.</p>}
                attached="marked.png"
                full={41}
                summarised
              />
            </Mock>
          }
        >
          <h3>Pictures and recordings</h3>
          <p>
            Click the paperclip, paste a picture into the message box, or drop files onto the conversation: a
            screenshot with the wanted part circled, a picture of the table you want to end up with, or a voice memo
            that says what you want. Up to 4 files on a message. Large pictures are made smaller; recordings can be 10
            minutes long and may be MP3, WAV, M4A, OGG or FLAC.
          </p>
          <p>
            Not every model can see or hear. When the model program says what the model takes (Ollama and llama.cpp
            do), a file it has no use for is turned away as soon as you attach it, and nothing is sent. When the
            program does not say and then rejects the file, SiteJanitor takes the attachments out of the conversation
            again and tells you, so the conversation keeps working.
          </p>

          <h3 id="assistant-research">Research on the internet</h3>
          <p>
            A question that one page cannot answer (&quot;is a heat pump cheaper to run than a gas boiler?&quot;) takes
            many pages. Press the globe button beside the paperclip: a card opens with your question, three depths
            and <Ui>Start research</Ui>. The assistant then works by itself, and every step appears in the conversation
            as a line you can open:
          </p>
          <ol>
            <li>It plans a few searches that cover different sides of the question.</li>
            <li>
              It runs them on the <a href="#assistant-settings">search engine you chose</a> (DuckDuckGo as it comes) and
              picks the pages most worth reading.
            </li>
            <li>
              It reads each page (its main text, without menus and scripts) and takes short notes on what the page says
              about the question.
            </li>
            <li>
              At <Ui>Standard</Ui> and <Ui>Deep</Ui> it looks over its notes for what is still missing, and searches
              and reads again.
            </li>
            <li>
              It writes a report from its notes. After each statement stands the number of the page it comes from, as a
              link.
            </li>
          </ol>
          <p>
            <Ui>Quick</Ui> makes up to 3 searches and reads up to 5 pages, <Ui>Standard</Ui> 6 and 10,{' '}
            <Ui>Deep</Ui> 11 and 18. With a model on your own computer that takes from a few minutes to a quarter of an
            hour or more. <Ui>Stop</Ui> ends it at any step. <Ui>Copy</Ui> and <Ui>Save as Markdown</Ui> under the
            report take it along with its sources, and you can go on asking about it in the same conversation.
          </p>
          <p>
            <b>What you agree to with Start.</b> No tabs are opened: the pages are fetched in the background, as a
            visitor who is not signed in anywhere, and nothing on them runs. You are not asked before each search and
            page. The pages are on sites nobody knows beforehand, so your browser asks you to let SiteJanitor read
            every site: the same access as <Ui>On every site, automatically</Ui> under the shield, where you can take
            it back. The search words go to the search engine you chose, each site sees one visit, and the text of the pages goes to
            the model you connected.
          </p>
          <p>
            <b>How far to trust it.</b> The list of sources under the report is written by SiteJanitor from the pages
            that were really read, so no address in it is made up. The report itself is written by the model: it can
            misread a page or lean on a poor one. Follow the numbers for anything that matters. Pages that show their
            text only through JavaScript, or turn away visitors who are not a person in a browser, cannot be read and
            are passed over; results that lead to your own computer or network are never read.
          </p>

          <h3 id="assistant-settings">Letting it work without asking</h3>
          <p>
            Four things the assistant asks about before it does them: running code on the page, clicking and typing,
            searching the internet, and opening an address in a new tab. On the <Ui>Settings</Ui> tab each has two
            choices, <Ui>Ask me</Ui> and <Ui>Don&apos;t ask</Ui>. <Ui>YOLO mode</Ui> switches the question off for all
            four; switch it off again and each goes back to what you had set before. <Ui>Ask about everything again</Ui>{' '}
            brings every question back. The choices are kept until you change them.
          </p>
          <p>
            While a question is switched off, the assistant&apos;s bar says so (<Ui>YOLO</Ui>, or how many of the four are
            off), and every step still shows in the conversation. Keep in mind what the question was for: a page, a
            picture or a search result can hold text written to talk a model into things, code and clicks act as you
            with everything you are signed in to, and nobody looks at them first. Passwords are still never typed.
          </p>
          <p>
            A browser lets SiteJanitor see a site only in answer to your click. A tab the assistant opens without
            asking has no such click, so it can read the new page only when you chose <Ui>On every site, automatically</Ui>.
          </p>
          <p>
            <b>OpenCode mode</b>, at the foot of the same tab, is for those who code with OpenCode: it lets the model
            that runs there use this browser. SiteJanitor then connects to OpenCode on this computer (and to nothing
            else) and carries out what it is sent: searching, opening and reading pages, clicking, typing, running
            code, in a window of its own that leaves your other tabs alone. It is off as SiteJanitor comes. Switched
            on, it needs the port OpenCode listens on and a token both sides hold, and the line below them says whether
            it is connected. SiteJanitor asks you nothing in this mode: OpenCode does, before a click or code. Use a
            browser profile without your sign-ins for it. The model works from your computer and under your IP address,
            so watch what it does: seeing that it does no damage and infringes nobody&apos;s rights or property,
            intellectual property included, is up to you. The same holds for the assistant when you let it work without
            asking.
          </p>
          <p>
            <b>Search engine</b>, on the same tab, is where the assistant&apos;s searches and its research go:{' '}
            <Ui>DuckDuckGo</Ui> (as it comes), <Ui>Bing</Ui>, or <Ui>Another one</Ui> by its address, with{' '}
            <code>%s</code> where the search words go (<code>https://searx.example.org/search?q=%s</code>; for a SearXNG
            instance its address alone is enough). Only these two are built in because research fetches the results in
            the background, and most search engines (Google, Brave, Startpage) answer that with a check for robots in
            place of results. Until an address of your own is one a search can go to, DuckDuckGo is used. The choice
            holds from the next search on.
          </p>
          <p id="keep-your-settings">
            <b>Keep your settings</b>, on the same tab. SiteJanitor keeps its settings in this browser, and a browser
            may throw them away when the add-on is removed or installed anew. <Ui>Save to a file</Ui> writes all of
            them to one file in <code>Downloads/SiteJanitor/</code>: the model and its key, what the assistant may do
            without asking, the search engine, OpenCode mode, the server, your recipes and the assistant&apos;s memory.
            Do it before you update. <Ui>Bring in a file…</Ui> shows what such a file holds and, with your yes, puts it
            in place of what is set; the panel then starts afresh. With <Ui>With keys and tokens</Ui> ticked the file
            holds your API keys and the OpenCode token as plain text: keep it where only you can read it. Unticked,
            they are left out. Which sites SiteJanitor may see is not in the file: the browser keeps that, and asks
            again.
          </p>
          <p>
            <b>Steps.</b> The assistant stops after 14 steps on one message (a step is one answer of the model with the
            tools it uses in it) and says so; &quot;carry on&quot; lets it continue. On the same tab, set another number,
            or tick <Ui>No limit</Ui>: it then works until it is done or you press <Ui>Stop</Ui>, also when the model
            goes in circles.
          </p>
          <p>
            <b>Temperature</b>, on the same tab, is how freely the model picks its words: from 0 (steady, and the more
            reliable with tools) to 2 (varied, and more often wrong). Tick <Ui>Set it myself</Ui> and move the slider;
            unticked, the model runs as its program is set. It holds from your next message on.
          </p>

          <h3 id="assistant-thinking">Thinking</h3>
          <p>
            Many models reason before they answer. What the model thinks appears in the conversation as a part of its
            own, in front of the reply or the step it led to: headed <em>Thinking…</em> while it is written, then{' '}
            <em>Thought for 8 s</em>. <Ui>Hide</Ui> and <Ui>Show</Ui> on its heading close and open it; the
            conversation around it stays. New thinking comes open or closed as you last left one. It is for you to
            read and is not sent back to the model.
          </p>
          <p>
            <Ui>Thinking: …</Ui> next to the model&apos;s name sets how much the model thinks: <em>off</em> is the
            fastest, more thinking takes longer and often makes fewer mistakes, <em>default</em> leaves it to the
            model. Ollama says which amounts each model takes, and exactly those are offered. Other model programs do
            not say: the usual amounts are offered, and such a program may ignore the choice. It holds from your next
            message on, and the conversation stays.
          </p>

          <h3>Long conversations</h3>
          <p>
            A model can only read so much at once. The small meter under the message box shows how full that is. Before
            it is full, the earlier part of the conversation is summarised by the model, and the conversation carries
            on from that summary and the newest messages. A line in the conversation says so; click it to read the
            summary. <Ui>Summarise</Ui> does it on demand. Pictures and recordings are not carried over into a summary.
          </p>

          <h3 id="assistant-memory">Memory</h3>
          <p>
            A conversation ends when the panel closes. What the assistant should know next time is kept as notes, one
            sentence each. They are stored in this browser and given to whichever model you connect: change the model,
            and the next one knows the same.
          </p>
          <table>
            <tbody>
              <tr>
                <th>You say so</th>
                <td>
                  &quot;Remember that I want prices as plain numbers.&quot; A card in the conversation shows what was
                  kept; <Ui>Forget it</Ui> takes it back. &quot;Forget what I said about prices&quot; removes a note.
                </td>
              </tr>
              <tr>
                <th>It took several tries</th>
                <td>
                  When steps fail and the work then goes right, the assistant looks at what went wrong and asks:{' '}
                  <em>Should I remember this for next time?</em>, with the lesson in one sentence. <Ui>Remember</Ui>{' '}
                  keeps it, <Ui>No</Ui> drops it. Nothing is kept without your click.
                </td>
              </tr>
              <tr>
                <th>You type it</th>
                <td>
                  <Ui>Memory</Ui> under the message box lists every note, removes one with its ✕, and takes a new
                  one. The question after failed tries can be switched off there.
                </td>
              </tr>
            </tbody>
          </table>
          <p>
            A note holds on every page, or on one site only: how a site is built (its selectors) is kept for that
            site and shown to the assistant only there. A note is an instruction the model follows from then on, so
            read a lesson before you keep it, and remove a note when the site has changed. Up to 40 notes of 300
            characters.
          </p>
          <p>
            The notes live in this browser. To keep them outside it, open <Ui>Memory</Ui> and, under{' '}
            <Ui>A copy outside the browser</Ui>, press <Ui>Markdown</Ui> (a page to read) or <Ui>Backup (JSON)</Ui>: the
            file is saved in the <Ui>SiteJanitor</Ui> folder of your Downloads. <Ui>Bring in a backup…</Ui> adds the
            notes of a backup file to those you have, here or in another browser; nothing is removed and nothing is
            kept twice.
          </p>

          <h3>Good to know</h3>
          <ul>
            <li>
              Check the result. A small local model makes mistakes; the rows in the panel are what counts, not its
              sentence about them.
            </li>
            <li>
              <Ui>Keep</Ui> and <Ui>Drop</Ui> compare text, not numbers. For &quot;cheaper than 30&quot; the assistant
              writes a pattern; look at which rows went.
            </li>
            <li>
              The conversation is kept only while the panel is open. What should outlast it goes into the{' '}
              <a href="#assistant-memory">memory</a>.
            </li>
            <li>
              Answers are drawn as formatted text: headings, lists, tables, quotes, code and links. A wide table is
              scrolled sideways inside the answer. A link opens in a new tab; point at it to see its address. HTML in an
              answer is shown as typed, and pictures are not loaded.
            </li>
            <li>
              Text on a web page, in a screenshot or in a search result can be written to mislead a model. The
              assistant treats it as data, and cannot click, type, run code, search or open a tab without your yes, but
              it can still be talked into a wrong selection or into asking for something you did not want: read what a
              question says before you allow it.
            </li>
            <li>
              A site can tell the assistant&apos;s clicks and typing from a person&apos;s. Most take them; some ignore
              them, and what browsers reserve for a real click (choosing a file, a pop-up window) does not happen.
            </li>
          </ul>

          <h3 id="assistant-dictation">Dictating instead of typing</h3>
          <p>
            In Firefox, with the separate add-on <strong>Blurt</strong> installed (speech to text on your own
            computer), a microphone button appears at the right end of whichever text box in the panel has the
            cursor: the message box here, a field&apos;s name, a filter. Hold it and talk, or click it to start and
            again to stop. Blurt&apos;s key (<kbd>F8</kbd> unless you changed it) does the same, and{' '}
            <kbd>Esc</kbd> throws a recording away.
          </p>
          <p>
            The first time, a SiteJanitor page opens in a tab: press <Ui>Allow the microphone</Ui> there and leave{' '}
            <Ui>Remember this decision</Ui> ticked in Firefox&apos;s question, then press the microphone button again.
            SiteJanitor does not listen itself; the sound stays inside
            Blurt&apos;s button, and the panel gets the text. Without Blurt, nothing changes.
          </p>
        </Split>
      </Section>
    </>
  );
}
