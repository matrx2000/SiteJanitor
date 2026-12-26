import {
  Mock,
  MockAdvanced,
  MockClean,
  MockDownload,
  MockExport,
  MockField,
  MockGrab,
  MockPublish,
  MockPublished,
  MockRecipeChips,
  MockRecording,
  MockRows,
  MockTidy,
} from './mocks';
import { Code, Example, Section, Split, Ui } from './parts';

/** Worked examples that need nothing but the add-on. */
export function AddonExamples() {
  return (
    <Section
      id="examples"
      title="Examples"
      lead="Seven things people do with the add-on alone. Nothing leaves your browser until you copy or save it."
    >
      <Example
        id="ex-pdf-list"
        n={1}
        title="Every PDF on a page, downloaded"
        situation="A page links to forty reports and you want all of them, without clicking forty times."
        steps={[
          <>
            Open the page and click the <Ui>SiteJanitor</Ui> button.
          </>,
          <>
            Under <em>or grab all the</em>, click <Ui>Links</Ui>.
          </>,
          <>
            In <Ui>Keep</Ui>, type <code>.pdf</code>.
          </>,
          <>
            Under the rows, in <Ui>Download the files</Ui>, click <Ui>Set up</Ui>.
          </>,
          <>
            In <Ui>Save into</Ui>, type a folder, for example <code>Reports/Council 2026</code>. It is made inside
            your Downloads folder.
          </>,
          <>
            Choose <Ui>A few at a time</Ui>, then click <Ui>Download 40 files</Ui>.
          </>,
        ]}
        picture={
          <Mock>
            <MockGrab on="links" />
            <MockTidy keep=".pdf" />
            <MockDownload folder="Reports/Council 2026" mode="A few at a time" files={40} first="minutes-12-12.pdf" />
          </Mock>
        }
        result={
          <>
            The forty files in <code>Downloads/Reports/Council 2026/</code>. The card shows each file as it arrives, and
            which ones failed. You can close the panel meanwhile.
          </>
        }
        tips={[
          <>
            Videos and other files work the same way: type <code>.mp4</code> in <Ui>Keep</Ui>. For big files choose{' '}
            <Ui>One by one</Ui>.
          </>,
          <>
            Only want the addresses, for a download tool of your own? At the bottom choose <Ui>List</Ui>, then{' '}
            <Ui>Save</Ui>: a text file with one address per line.
          </>,
          <>
            <code>report*2026</code> in <Ui>Keep</Ui> keeps only links whose text or address contains &quot;report&quot;
            and, later, &quot;2026&quot;.
          </>,
          <>
            For several file types, tick <Ui>Regex</Ui> and type <code>\.(pdf|docx?)$</code>.
          </>,
        ]}
      />

      <Example
        id="ex-products"
        n={2}
        title="A product listing as a spreadsheet"
        situation="A shop category shows thirty products. You want name, price and availability in a spreadsheet."
        steps={[
          <>
            Click <Ui>Pick something on the page</Ui>, then click one product card: the whole card, not its title. The
            label on the page says how many it found.
          </>,
          <>
            If the count is wrong, use <Ui>Fewer</Ui> / <Ui>More</Ui> until the outlines sit on exactly the cards.
          </>,
          <>
            Click <Ui>Add a field, like a price or a date</Ui>, then click the price inside one card. Name it{' '}
            <code>price</code>. In <Ui>Only part</Ui> type <code>(\d+[.,]\d+)</code>, so that &quot;EUR 129,90&quot;
            becomes &quot;129,90&quot;. Press <Ui>Add field</Ui>.
          </>,
          <>
            Add another field: click the &quot;In stock&quot; label and name it <code>stock</code>.
          </>,
          <>
            Choose <Ui>CSV</Ui> and <Ui>Save</Ui>.
          </>,
        ]}
        picture={
          <Mock>
            <MockField name="price" pattern="(\d+[.,]\d+)" sample="129,90" />
            <MockRows
              count={30}
              stepper
              fields={['price', 'stock']}
              rows={[
                {
                  text: 'Camp stove Trek 2 EUR 129,90 In stock',
                  url: 'https://shop.example/p/1',
                  fields: { price: '129,90', stock: 'In stock' },
                },
                {
                  text: 'Tent Ridge 3 EUR 249,00 Sold out',
                  url: 'https://shop.example/p/3',
                  fields: { price: '249,00', stock: 'Sold out' },
                },
              ]}
            />
            <MockExport format="CSV" />
          </Mock>
        }
        result={
          <>
            A CSV file with the columns <code>text</code>, <code>url</code>, <code>image</code>, <code>price</code> and{' '}
            <code>stock</code>. A card without a price gets an empty cell.
          </>
        }
        tips={[
          <>
            <code>text</code> holds everything the card says. For the product name on its own, add a field: click the
            title and name it <code>name</code>.
          </>,
          <>
            Only want what is available? Type <code>sold out</code> in <Ui>Drop</Ui>.
          </>,
        ]}
      />

      <Example
        id="ex-table"
        n={3}
        title="A web table as CSV with real columns"
        situation="A page shows a table. Copy and paste mangles it."
        steps={[
          <>
            Click <Ui>Table rows</Ui>. If the page has several tables, use <Ui>Pick something on the page</Ui> and click
            one row of the table you want instead.
          </>,
          <>
            Click <Ui>Add a field</Ui>, click a cell in the first column of any row, and name it, for example{' '}
            <code>station</code>.
          </>,
          <>
            Repeat for each column you need: <code>departure</code>, <code>platform</code>.
          </>,
          <>
            Export as <Ui>CSV</Ui>.
          </>,
        ]}
        picture={
          <Mock>
            <MockGrab on="table-rows" />
            <MockRows
              count={18}
              fields={['station', 'departure', 'platform']}
              rows={[
                {
                  text: 'Graz Hbf | 08:12 | 3',
                  fields: { station: 'Graz Hbf', departure: '08:12', platform: '3' },
                },
                {
                  text: 'Bruck an der Mur | 08:47 | 1',
                  fields: { station: 'Bruck an der Mur', departure: '08:47', platform: '1' },
                },
              ]}
            />
          </Mock>
        }
        result={
          <>
            One CSV column per field. Each field remembers which cell of the row it reads, so every row gets its own
            values.
          </>
        }
        tips={[
          <>
            In a hurry? Skip the fields. Each row&apos;s <code>text</code> is its cells joined with <code> | </code>,
            which is often enough to read or to split later.
          </>,
          <>
            The header row comes along as a row. Remove it with its ✕, or with <Ui>Drop</Ui>.
          </>,
        ]}
      />

      <Example
        id="ex-images"
        n={4}
        title="All image addresses of a gallery"
        situation="You want the pictures of a gallery, not the icons and logos around it."
        steps={[
          <>
            Click <Ui>Images</Ui>.
          </>,
          <>
            Thumbnails, icons and tracking pixels come along. Remove them with <Ui>Drop</Ui>: tick <Ui>Regex</Ui> and
            type <code>icon|logo|pixel|\.svg$</code>.
          </>,
          <>Hover the rows to see which image each one is. Remove stragglers with the ✕.</>,
          <>
            Export as <Ui>List</Ui>.
          </>,
        ]}
        picture={
          <Mock>
            <MockGrab on="images" />
            <MockTidy drop="icon|logo|pixel|\.svg$" regex />
            <MockExport format="List" />
          </Mock>
        }
        result={
          <>
            One image address per line. On pages that load images only as you scroll, SiteJanitor takes the real address,
            not the placeholder.
          </>
        }
        tips={[
          <>
            If each thumbnail links to a full-size image, use <Ui>Pick something on the page</Ui> and click one thumbnail
            instead. The row&apos;s <code>url</code> is then the full-size image, and the list holds those.
          </>,
        ]}
      />

      <Example
        id="ex-article"
        n={5}
        title="A clean copy of an article"
        situation="You want to keep an article, or hand its text to another tool, without the navigation, adverts and scripts around it."
        steps={[
          <>
            Open the <Ui>Clean page</Ui> tab.
          </>,
          <>
            Click <Ui>Erase by clicking</Ui>, then click the header, the sidebar, the comments and anything else you do
            not want. <Ui>Undo</Ui> brings back a wrong click. Press <kbd>Esc</kbd> when done.
          </>,
          <>
            Leave <Ui>Scripts</Ui>, <Ui>Comments</Ui> and <Ui>Embedded frames</Ui> ticked. Tick <Ui>Styling (CSS)</Ui>{' '}
            and <Ui>Images and media</Ui> as well if you only want the text and its structure.
          </>,
          <>
            Press <Ui>Save</Ui>.
          </>,
        ]}
        picture={
          <Mock>
            <MockClean
              erased={5}
              out={['Scripts', 'Comments', 'Embedded frames', 'Styling (CSS)', 'Images and media']}
              after="38 KB"
              smaller={91}
            />
          </Mock>
        }
        result={
          <>
            An <code>.html</code> file in <code>Downloads/SiteJanitor/</code>, often a small fraction of the original
            size. The live page is back to normal after a reload.
          </>
        }
      />

      <Example
        id="ex-many-pages"
        n={6}
        title="The same grab on many pages"
        situation="You go through the same kind of page again and again: the result list of a job board, each day's page of a schedule."
        steps={[
          <>Set up the grab once: the items, the fields, Keep and Drop.</>,
          <>
            Click <Ui>Save as recipe</Ui> and give it a name, for example <code>jobs</code>.
          </>,
          <>
            On the next page of that site, the recipe is offered as a chip under <em>or use a recipe</em>. One click
            applies everything.
          </>,
          <>
            Export each page, or copy and paste the rows together as you go.
          </>,
        ]}
        picture={
          <Mock>
            <MockRecipeChips names={['jobs', 'Links: .pdf']} on="jobs" />
          </Mock>
        }
        result={<>The same rows, fields and filters on every page, in one click each.</>}
        tips={[
          <>
            While the panel stays open you do not even need the chip: go to the next page and the same grab is applied
            to it.
          </>,
          <>
            Tired of clicking the toolbar button on each page? Click the shield icon and choose{' '}
            <Ui>On every site, automatically</Ui>.
          </>,
          <>
            If a server is available, it can follow the &quot;next&quot; link for you: see{' '}
            <a href="#ex-catalogue">example 10</a>.
          </>,
        ]}
      />

      <Example
        id="ex-selector"
        n={7}
        title="A tested selector for your own code"
        situation="You write your own scraper or a browser test and need a CSS selector that matches the items, and only them."
        steps={[
          <>
            Pick an item and adjust with <Ui>Fewer</Ui> / <Ui>More</Ui> until the outlines are right.
          </>,
          <>
            Open <Ui>Advanced: selectors and sample output</Ui> under the rows.
          </>,
          <>
            Copy the <em>Items</em> selector. The selectors of your fields are listed below it.
          </>,
        ]}
        picture={
          <Mock>
            <MockAdvanced
              items="li.product"
              fields={[
                ['price', '.price /(\\d+[.,]\\d+)/'],
                ['added', 'time @datetime'],
              ]}
            />
          </Mock>
        }
        result={
          <>
            A selector that was checked against the live page. It describes what the element is (its tag and classes),
            and leaves out momentary state such as <code>active</code> or <code>selected</code>.
          </>
        }
      />
    </Section>
  );
}

/** Publishing, the examples that need a server, and recording a sign-in. */
export function ServerExamples() {
  return (
    <>
      <Section
        id="publish"
        title="Publish as an API"
        lead="With a SiteJanitor server, a grab keeps itself fresh. The server reads the page again on a schedule and serves the rows as JSON, CSV and RSS."
      >
        <Split
          picture={
            <>
              <Mock caption="Step 4, at the bottom of Extract data.">
                <MockPublish name="shop-example-items" refresh="every hour" reading="Every hour, next at 15:30" paging="none" />
              </Mock>
              <Mock caption="After the first crawl.">
                <MockPublished name="shop-example-items" rows={24} reading="Every hour" />
              </Mock>
            </>
          }
        >
          <p className="h-note">
            This part needs a SiteJanitor server that someone has set up. Everything above works without one.
          </p>
          <ol className="h-steps">
            <li>Grab and tidy what you want, as always.</li>
            <li>
              Scroll to <Ui>Publish as an API</Ui> and click <Ui>Set up</Ui>.
            </li>
            <li>
              First time only: enter the <Ui>Server address</Ui> and the <Ui>API key</Ui>. Both are shown at the top of
              the server&apos;s web console.
            </li>
            <li>
              Fill in the form and click <Ui>Publish</Ui>. The server reads the page straight away, and the panel shows
              how many rows it found and the addresses to read them from.
            </li>
          </ol>
          <table>
            <tbody>
              <tr>
                <th>
                  <Ui>Name</Ui>
                </th>
                <td>
                  Becomes the address, <code>/data/name.json</code>. Publishing under a name that exists replaces that
                  API.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>Refresh</Ui>
                </th>
                <td>
                  A schedule in plain words. The line underneath shows how the server reads it. Empty means on demand
                  only.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>More pages</Ui>
                </th>
                <td>This page only, follow a &quot;next&quot; link, or scroll to load more.</td>
              </tr>
              <tr>
                <th>
                  <Ui>Also download the files…</Ui>
                </th>
                <td>Saves the files the rows link to on the server, on every run.</td>
              </tr>
              <tr>
                <th>
                  <Ui>Parts of the address…</Ui>
                </th>
                <td>
                  Shown when the address has a query such as <code>?q=tents</code>. Lets whoever calls the API supply
                  that part.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>Sign in first</Ui>
                </th>
                <td>
                  For pages that need an account. See <a href="#sign-ins">Sign-ins</a>.
                </td>
              </tr>
              <tr>
                <th>
                  <Ui>More ways to trigger a crawl</Ui>
                </th>
                <td>Slow down while nothing changes, ask the site first, or watch a feed.</td>
              </tr>
            </tbody>
          </table>
        </Split>

        <h3>Ways to write a schedule</h3>
        <table>
          <thead>
            <tr>
              <th>You type</th>
              <th>The server reads it as</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>every 15 minutes</code>, <code>every 2 hours</code>, <code>hourly</code>
              </td>
              <td>That long after the previous crawl finished</td>
            </tr>
            <tr>
              <td>
                <code>twice a day</code>, <code>4 times an hour</code>
              </td>
              <td>Every 12 hours, every 15 minutes</td>
            </tr>
            <tr>
              <td>
                <code>every day at 08:00</code>, <code>daily at 7am</code>
              </td>
              <td>Every day at that time, in the server&apos;s time zone</td>
            </tr>
            <tr>
              <td>
                <code>weekdays at 7am</code>, <code>weekends at noon</code>
              </td>
              <td>Monday to Friday, Saturday and Sunday</td>
            </tr>
            <tr>
              <td>
                <code>mondays and thursdays at 18:00</code>
              </td>
              <td>Those days</td>
            </tr>
            <tr>
              <td>
                <em>empty</em>, <code>on demand</code>
              </td>
              <td>Never on its own</td>
            </tr>
          </tbody>
        </table>
        <p>
          Only the recipe is sent to the server: the page address, what to grab, the fields, the filters and when. Never
          your cookies or the page itself. So the server sees the page as a signed-out visitor, unless you choose a
          sign-in. Rows you removed with ✕ are not part of the recipe.
        </p>
      </Section>

      <Section
        id="server-examples"
        title="Examples with a server"
        lead="Each of these starts like the examples above and ends in the publish form. The pictures show only the settings that matter."
      >
        <Example
          id="ex-feed"
          n={8}
          needs="Server"
          title="A page without a feed, in your feed reader"
          situation="A site lists announcements but offers no RSS feed."
          steps={[
            <>
              Pick one announcement so that all of them are grabbed. Check that each row has a link under its text.
            </>,
            <>
              In the publish form set <Ui>Name</Ui> to <code>council-news</code> and <Ui>Refresh</Ui> to{' '}
              <code>every hour</code>.
            </>,
            <>
              Click <Ui>Publish</Ui> and wait for <em>Live. The server found 20 rows.</em>
            </>,
            <>
              Copy the RSS address, add <code>?key=</code> and the server&apos;s read-only key (the &quot;flow key&quot;,
              shown in its web console), and subscribe to it in your feed reader.
            </>,
          ]}
          picture={
            <Mock>
              <MockPublish name="council-news" refresh="every hour" reading="Every hour, next at 15:30" />
            </Mock>
          }
          result={
            <>
              A feed with one entry per announcement:
              <Code>http://127.0.0.1:8787/data/council-news.rss?key=YOUR_FLOW_KEY</Code>
            </>
          }
          tips={[
            <>
              Use the flow key, not the main key, in an address. It can only read, so a leaked feed address cannot
              change anything.
            </>,
          ]}
        />

        <Example
          id="ex-prices"
          n={9}
          needs="Server"
          title="Price watch"
          situation="You want to know when the price of any product in a category changes."
          steps={[
            <>
              Grab the products and add a <code>price</code> field, as in <a href="#ex-products">example 2</a>.
            </>,
            <>
              In the publish form set <Ui>Refresh</Ui> to <code>every 2 hours</code>.
            </>,
            <>
              Open <Ui>More ways to trigger a crawl</Ui> and tick <Ui>Slow down while nothing changes</Ui>.
            </>,
            <>
              Click <Ui>Publish</Ui>.
            </>,
          ]}
          picture={
            <Mock>
              <MockPublish name="gear-prices" refresh="every 2 hours" reading="Every 2 hours, next at 16:30" adaptive />
            </Mock>
          }
          result={
            <>
              An API whose rows carry the current price:
              <Code>{`{ "text": "Camp stove Trek 2", "url": "https://shop.example/p/1", "price": "129,90" }`}</Code>
              The server also announces every row that is new or has changed, so a program or a Node-RED flow can send
              you a message when a price moves.
            </>
          }
          tips={[
            <>
              While prices stay the same, the wait doubles: 4, 8, then 16 hours. The first change brings it back to
              every 2 hours.
            </>,
          ]}
        />

        <Example
          id="ex-catalogue"
          n={10}
          needs="Server"
          title="A whole catalogue across many pages"
          situation="The listing is spread over pages, with a &quot;Next&quot; link at the bottom."
          steps={[
            <>Grab the items on the first page.</>,
            <>
              In the publish form, under <Ui>More pages</Ui> choose <Ui>&quot;Next&quot; link</Ui>, click{' '}
              <Ui>Pick the &quot;next&quot; link on the page</Ui>, and click that link on the page.
            </>,
            <>
              Set <Ui>Stop after</Ui> to <code>20</code> pages.
            </>,
            <>
              Set <Ui>Refresh</Ui> to <code>every day at 06:00</code> and click <Ui>Publish</Ui>.
            </>,
          ]}
          picture={
            <Mock>
              <MockPublish
                name="shop-catalogue"
                refresh="every day at 06:00"
                reading="Every day at 06:00, next at 06:00"
                paging="next"
                nextText="Next ›"
                limit={20}
              />
            </Mock>
          }
          result={<>One API with the rows of all pages, without repeats. The server stops early when there is no further &quot;next&quot; link.</>}
          tips={[
            <>
              Pick the &quot;Next&quot; link itself, not the link to page &quot;2&quot;. The link to &quot;2&quot; leads
              to page 2 forever.
            </>,
            <>Many pages take time. A daily schedule suits a long catalogue better than one every few minutes.</>,
          ]}
        />

        <Example
          id="ex-scroll"
          n={11}
          needs="Server"
          title="A page that loads more as you scroll"
          situation="There is no &quot;Next&quot; link. More items appear as you scroll down."
          steps={[
            <>Grab the items you can see.</>,
            <>
              In the publish form, under <Ui>More pages</Ui> choose <Ui>Scrolling</Ui>.
            </>,
            <>
              Set <Ui>Stop after</Ui> to <code>10</code> loads and click <Ui>Publish</Ui>.
            </>,
          ]}
          picture={
            <Mock>
              <MockPublish name="feed-posts" refresh="every 30 minutes" reading="Every 30 minutes, next at 15:00" paging="scroll" limit={10} />
            </Mock>
          }
          result={
            <>
              The server scrolls to the bottom, waits for more to load, and repeats until nothing more comes or the limit
              is reached. Then it reads everything at once.
            </>
          }
          tips={[
            <>
              Too few rows? Some pages load more only through a &quot;Load more&quot; button. Choose{' '}
              <Ui>&quot;Next&quot; link</Ui> instead and pick that button. Keep <Ui>No duplicates</Ui> ticked.
            </>,
          ]}
        />

        <Example
          id="ex-search"
          n={12}
          needs="Server"
          title="A site's search as your own search API"
          situation="A site has a search page but no API. You want to ask it from a program."
          steps={[
            <>
              Search for something on the site, for example &quot;tents&quot;. The address becomes{' '}
              <code>https://shop.example/search?q=tents&amp;sort=price</code>.
            </>,
            <>Grab the results and add the fields you need.</>,
            <>
              In the publish form, set <Ui>Refresh</Ui> to <Ui>on demand</Ui>.
            </>,
            <>
              Under <Ui>Parts of the address a caller may change</Ui>, tick <code>q</code>. Click <Ui>Publish</Ui>.
            </>,
          ]}
          picture={
            <Mock>
              <MockPublish
                name="shop-search"
                refresh=""
                reading="On demand only"
                parts={[
                  { name: 'q', value: 'tents', on: true },
                  { name: 'sort', value: 'price', on: false },
                ]}
              />
            </Mock>
          }
          result={
            <>
              Any search is now one address:
              <Code>{`/data/shop-search.json            the page as you published it (q=tents)
/data/shop-search.json?q=stoves   the same recipe on the search for "stoves"`}</Code>
              The first call for a new word makes the server read that page on the spot, which takes a few seconds. The
              same word is then answered from memory for an hour.
            </>
          }
        />

        <Example
          id="ex-documents"
          n={13}
          needs="Server"
          title="An archive of every new document"
          situation="An authority publishes minutes as PDF files on one page. You want every new one saved, without looking."
          steps={[
            <>
              Click <Ui>Links</Ui> and type <code>.pdf</code> in <Ui>Keep</Ui>, as in <a href="#ex-pdf-list">example 1</a>.
            </>,
            <>
              In the publish form set <Ui>Refresh</Ui> to <code>every day at 07:00</code>.
            </>,
            <>
              Tick <Ui>Also download the files these rows link to</Ui> and click <Ui>Publish</Ui>.
            </>,
          ]}
          picture={
            <Mock>
              <MockPublish
                name="council-minutes"
                refresh="every day at 07:00"
                reading="Every day at 07:00, next at 07:00"
                download
              />
            </Mock>
          }
          result={
            <>
              The files, in the folder <code>downloads/council-minutes</code> on the server. Each run fetches only what
              is new, up to 50 files at a time.
            </>
          }
          tips={[
            <>
              Together with a sign-in this also fetches files from behind an account, such as invoices from a customer
              portal.
            </>,
          ]}
        />

        <Example
          id="ex-feed-watch"
          n={14}
          needs="Server"
          title="Crawl the moment something is posted"
          situation="A blog has a feed, but you need more than the feed gives: fields from the page itself. And you want it soon after publication, without crawling every few minutes."
          steps={[
            <>Grab the posts on the page, with their fields.</>,
            <>
              In the publish form, open <Ui>More ways to trigger a crawl</Ui> and put the address of the blog&apos;s RSS
              feed or sitemap into <Ui>Watch a feed</Ui>.
            </>,
            <>
              Set <Ui>Refresh</Ui> to <code>every day at 03:00</code> as a safety net, or to <Ui>on demand</Ui> to rely
              on the feed alone. Click <Ui>Publish</Ui>.
            </>,
          ]}
          picture={
            <Mock>
              <MockPublish
                name="blog-posts"
                refresh="every day at 03:00"
                reading="Every day at 03:00, next at 03:00"
                watch="https://blog.example/feed.xml"
              />
            </Mock>
          }
          result={
            <>
              The server looks at the feed every 5 minutes, which costs the site one tiny request. As soon as the feed
              lists something new, the page is read in full.
            </>
          }
          tips={[
            <>
              For a plain page that rarely changes and has no feed, tick <Ui>Ask the site first whether the page changed</Ui>{' '}
              instead. Leave that one off for pages that fill themselves in after loading.
            </>,
          ]}
        />
      </Section>

      <Section
        id="sign-ins"
        title="Sign-ins"
        lead="For pages that are only visible with an account. You record how you sign in once; the server repeats it before it reads the page."
      >
        <Example
          id="ex-sign-in"
          n={15}
          needs="Server"
          title="Data behind a sign-in"
          situation="The page you need is only visible with an account: a supplier portal, a members' area."
          steps={[
            <>Sign out of the site and open its sign-in page.</>,
            <>
              Open the <Ui>Sign-ins</Ui> tab and click <Ui>Start recording</Ui>. A red badge on the page shows that the
              recording is on.
            </>,
            <>
              Sign in as you always do, then click <Ui>Stop</Ui>.
            </>,
            <>
              Remove steps that do not belong, such as a click on a cookie notice, with the ✕ next to them. Give the
              sign-in a name and click <Ui>Save on the server</Ui>.
            </>,
            <>
              Wait until the list at the top says <em>Works. Last signed in …</em>
            </>,
            <>
              Go to the page with the data, grab what you need, and in the publish form choose the sign-in under{' '}
              <Ui>Sign in first</Ui>.
            </>,
          ]}
          picture={
            <Mock>
              <MockRecording
                steps={[
                  <>
                    Type <b>orders@firm.example</b> into <i>E-mail</i>
                  </>,
                  <>
                    Type <b>••••••••</b> into <i>Password</i>
                  </>,
                  <>
                    Click <i>Sign in</i>
                  </>,
                ]}
              />
              <MockPublish name="open-orders" refresh="weekdays at 7am" reading="Weekdays at 07:00, next at 07:00" login="supplier-portal" />
            </Mock>
          }
          result={
            <>
              An API whose rows are what the signed-in account sees. The server signs in once, keeps the session, and
              signs in again by itself when the site has signed it out.
            </>
          }
        />
        <h3>Before you save a sign-in</h3>
        <ul>
          <li>
            <strong>Saving sends the user name and password you typed to your server.</strong> The password is kept there
            encrypted and is never shown again. Use an account made for this, with as few rights as the site allows.
          </li>
          <li>Sites that ask for a captcha, or for a code from your phone, cannot be signed in to this way.</li>
          <li>
            If the user name is on one page and the password on the next, first choose{' '}
            <Ui>On every site, automatically</Ui> under the shield icon. Otherwise the recording stops when the second
            page loads.
          </li>
          <li>
            One sign-in can serve any number of APIs on that site. <Ui>Try now</Ui> tests it again; <Ui>Delete</Ui>{' '}
            removes it, and the APIs that used it go back to reading as a visitor.
          </li>
        </ul>
      </Section>
    </>
  );
}

/** What can go wrong, and what the add-on keeps and sends. */
export function Closing() {
  return (
    <>
      <Section id="problems" title="Problems and what to do">
        <table className="h-problems">
          <thead>
            <tr>
              <th>What you see</th>
              <th>Reason and fix</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <em>Click the SiteJanitor button to start</em>
              </td>
              <td>
                The page has not been unlocked. Click the toolbar button on that page, or choose{' '}
                <Ui>On every site, automatically</Ui> under the shield icon.
              </td>
            </tr>
            <tr>
              <td>
                <em>This page is off limits</em>
              </td>
              <td>A browser page, the add-on store or a built-in viewer. Open a regular website.</td>
            </tr>
            <tr>
              <td>The pick grabs too many or too few</td>
              <td>
                Use <Ui>Fewer</Ui> / <Ui>More</Ui>. Or click a different part of the item: the whole card instead of its
                title. Or type a CSS selector.
              </td>
            </tr>
            <tr>
              <td>
                <em>Nothing like that on this page</em>
              </td>
              <td>Nothing matches here. If the page loads its content late, press the refresh icon above the rows.</td>
            </tr>
            <tr>
              <td>
                <em>Nothing left after tidying</em>
              </td>
              <td>Keep or Drop removed everything. Loosen them.</td>
            </tr>
            <tr>
              <td>A field is empty in some rows</td>
              <td>
                Those items do not have the value, or have it somewhere else. Click the field&apos;s chip and adjust{' '}
                <Ui>Where inside the item</Ui>.
              </td>
            </tr>
            <tr>
              <td>
                <em>The page cannot use one of these fields</em>
              </td>
              <td>
                A field&apos;s selector or its <Ui>Only part</Ui> pattern is not valid.
              </td>
            </tr>
            <tr>
              <td>
                <em>No answer from http://…</em>
              </td>
              <td>The server is not running, the address or port is wrong, or this computer cannot reach it.</td>
            </tr>
            <tr>
              <td>
                <em>The server did not accept that API key</em>
              </td>
              <td>A wrong key, or the read-only flow key. Publishing needs the main key from the web console.</td>
            </tr>
            <tr>
              <td>The server finds fewer rows than you see</td>
              <td>
                The server reads the page signed out, and without waiting as long as you did. Add a{' '}
                <a href="#sign-ins">sign-in</a> if the page needs an account. Open the page in a private window to see
                what a visitor gets.
              </td>
            </tr>
            <tr>
              <td>The recording stops after the first page of a sign-in</td>
              <td>Allow SiteJanitor on every site (shield icon) and record again.</td>
            </tr>
            <tr>
              <td>
                Assistant: <em>No answer from http://localhost:11434</em>
              </td>
              <td>
                The model program is not running, or listens at another address. LM Studio&apos;s local server has to be
                started first.
              </td>
            </tr>
            <tr>
              <td>
                Assistant: <em>… turned the add-on away (403)</em>
              </td>
              <td>
                Press <Ui>Connect</Ui> again and allow the browser&apos;s question. If it stays, set the environment
                variable <code>OLLAMA_ORIGINS</code> to <code>moz-extension://*,chrome-extension://*</code> and restart
                Ollama.
              </td>
            </tr>
            <tr>
              <td>The assistant selects the wrong thing, or goes in circles</td>
              <td>
                Pick one item on the page first, and name a text that is on the page. A larger model helps most.
              </td>
            </tr>
            <tr>
              <td>The assistant&apos;s meter is full after one or two messages</td>
              <td>
                The model&apos;s context window is small. Give it a larger one in the model program, or start a{' '}
                <Ui>New chat</Ui>.
              </td>
            </tr>
            <tr>
              <td>
                <em>… cannot look at pictures</em>, <em>… cannot listen to recordings</em>
              </td>
              <td>The connected model takes no pictures, or no sound. Connect one that does.</td>
            </tr>
            <tr>
              <td>
                <em>The model, or the program it runs in, did not take what you attached</em>
              </td>
              <td>
                The file was rejected and taken out of the conversation. Send the message again without it, or use
                another model.
              </td>
            </tr>
          </tbody>
        </table>
      </Section>

      <Section id="privacy" title="What is stored and sent">
        <table>
          <tbody>
            <tr>
              <th>Stored in this browser</th>
              <td>
                Your recipes, the address and key of the server you connected, and how you last set up a download
                (folder, how many at a time, file names).
              </td>
            </tr>
            <tr>
              <th>Sent to your server</th>
              <td>Recipes you publish, and sign-ins you save, including the password you typed. Nothing else.</td>
            </tr>
            <tr>
              <th>Sent to your model</th>
              <td>
                Only when you use the <a href="#assistant">assistant</a>, and only to the address you connected: your
                messages and attachments, what is set up in the panel with its first rows, and the parts of the page
                the assistant looks at. With a model on your own computer, nothing leaves it. No cookies or passwords
                are sent. The address, key and model name are stored in this browser; the conversation is not.
              </td>
            </tr>
            <tr>
              <th>Sent anywhere else</th>
              <td>Nothing. The add-on contacts no other address.</td>
            </tr>
            <tr>
              <th>What it may see</th>
              <td>Only pages you unlocked with the toolbar button, unless you allowed every site.</td>
            </tr>
          </tbody>
        </table>
        <p>
          Extracted data comes from web pages and is not to be trusted blindly. Be careful when opening a CSV in a
          spreadsheet: a cell that starts with <code>=</code> can be read as a formula.
        </p>
        <p className="h-foot">
          This guide covers the add-on. Setting up and running the server, its web console, the management API and
          Node-RED flows are described in <code>docs/manual.md</code> and <code>docs/use-cases.md</code> in the SiteJanitor
          project folder.
        </p>
      </Section>
    </>
  );
}
