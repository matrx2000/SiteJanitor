// GENERATED from addon/src/lib by "npm run build" in addon/. Do not edit: change the add-on code instead.
(function() {
	// src/lib/extract.ts
	var squash = (s) => (s ?? "").replace(/\s+/g, " ").trim();
	function resolve(el, raw) {
		if (!raw) return "";
		try {
			const url = new URL(raw, el.ownerDocument.baseURI).href;
			return url.startsWith("javascript:") ? "" : url;
		} catch {
			return "";
		}
	}
	function imageAddress(img) {
		const shown = img.currentSrc || resolve(img, img.getAttribute("src"));
		const lazy = img.getAttribute("data-src") ?? img.getAttribute("data-lazy-src") ?? img.getAttribute("data-original");
		return (!shown || shown.startsWith("data:")) && lazy ? resolve(img, lazy) : shown;
	}
	function textOf(el) {
		if (el.localName === "tr") return Array.from(el.children, (cell) => textOf(cell)).join(" | ");
		return squash(el.innerText ?? el.textContent);
	}
	/** Attributes that hold an address, which is made absolute. */
	var ADDRESS_ATTRS = /* @__PURE__ */ new Set([
		"href",
		"src",
		"action",
		"poster",
		"data-src",
		"data-href"
	]);
	/**
	* The value of one named field for one item.
	* Throws a SyntaxError when the field's selector or pattern is not valid.
	*/
	function fieldValue(item, field) {
		const pattern = field.pattern ? new RegExp(field.pattern, "i") : null;
		const el = field.selector ? item.querySelector(field.selector) : item;
		if (!el) return "";
		let value;
		if (field.take === "link") {
			const link = el.closest("a[href]") ?? el.querySelector("a[href]");
			value = link ? resolve(link, link.getAttribute("href")) : "";
		} else if (field.take === "image") {
			const img = el.localName === "img" ? el : el.querySelector("img");
			value = img ? imageAddress(img) : "";
		} else if (field.take === "html") value = el.innerHTML.trim();
		else if (field.take === "attr") {
			const raw = el.getAttribute(field.attr);
			value = ADDRESS_ATTRS.has(field.attr.toLowerCase()) ? resolve(el, raw) : squash(raw);
		} else value = textOf(el);
		if (pattern) {
			const match = pattern.exec(value);
			value = match ? match[1] ?? match[0] : "";
		}
		return value;
	}
	/** Turn a page element into a row: what it says, where it links, what it shows. */
	function elementToRow(el, id, fields = []) {
		const ownLink = el.closest("a[href]");
		const link = ownLink ?? el.querySelector("a[href]");
		const img = el.localName === "img" ? el : el.querySelector("img");
		const url = link ? resolve(link, link.getAttribute("href")) : "";
		const image = img ? imageAddress(img) : "";
		const text = textOf(el) || squash(img?.getAttribute("alt")) || squash(el.getAttribute("aria-label")) || squash(el.getAttribute("title"));
		let key;
		if (ownLink && url) key = `url:${url}`;
		else if (el.localName === "img" && image) key = `img:${image}`;
		else key = `row:${text}\n${url}\n${image}`;
		if (!fields.length) return {
			id,
			text,
			url,
			image,
			key
		};
		const values = Object.fromEntries(fields.map((field) => [field.name, fieldValue(el, field)]));
		return {
			id,
			text,
			url,
			image,
			key,
			fields: values
		};
	}
	/** A row as it is exported and served: the built-in columns, then the named fields. */
	function flatten(row) {
		return {
			text: row.text,
			url: row.url,
			image: row.image,
			...row.fields
		};
	}
	// src/lib/filter.ts
	var escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	/**
	* Turn what the user typed into a tester.
	* Plain mode: case-insensitive "contains", where * matches anything.
	* Regex mode: a case-insensitive regular expression.
	* Returns null for an empty box. Throws on an invalid regex.
	*/
	function compilePattern(pattern, regex) {
		const trimmed = pattern.trim();
		if (!trimmed) return null;
		const source = regex ? trimmed : trimmed.split("*").map(escapeRegExp).join(".*");
		return new RegExp(source, "i");
	}
	function tryCompile(pattern, regex) {
		try {
			return { re: compilePattern(pattern, regex) };
		} catch (e) {
			return {
				re: null,
				error: e instanceof Error ? e.message : "Invalid pattern"
			};
		}
	}
	/** A row matches if its text, its link, its image address or one of its fields matches. */
	var matches = (re, row) => re.test(row.text) || re.test(row.url) || re.test(row.image) || row.fields !== void 0 && Object.values(row.fields).some((value) => re.test(value));
	function applyFilter(rows, options) {
		const keep = tryCompile(options.keep, options.regex);
		const drop = tryCompile(options.drop, options.regex);
		let out = rows.filter((row) => (!keep.re || matches(keep.re, row)) && !(drop.re && matches(drop.re, row)));
		if (options.dedupe) out = dedupe(out);
		return {
			rows: out,
			keepError: keep.error,
			dropError: drop.error
		};
	}
	/**
	* Keep the first row for each key. If a later duplicate knows something the
	* first one doesn't (e.g. a thumbnail link followed by a titled link to the
	* same address), fold that into the row we keep.
	*/
	function dedupe(rows) {
		const seen = /* @__PURE__ */ new Map();
		const out = [];
		for (const row of rows) {
			const at = seen.get(row.key);
			if (at === void 0) {
				seen.set(row.key, out.length);
				out.push(row);
				continue;
			}
			const kept = out[at];
			if (!kept) continue;
			if (!kept.text && row.text || !kept.image && row.image) out[at] = {
				...kept,
				text: kept.text || row.text,
				image: kept.image || row.image
			};
		}
		return out;
	}
	// src/lib/server-extractor.ts
	function extract(recipe) {
		const found = Array.from(document.querySelectorAll(recipe.selector));
		const fields = recipe.fields ?? [];
		const result = applyFilter(found.map((el, index) => elementToRow(el, index, fields)), recipe.filter);
		const invalid = result.keepError ?? result.dropError;
		if (invalid) throw new SyntaxError(`Invalid filter pattern: ${invalid}`);
		return {
			matched: found.length,
			rows: result.rows.map((row) => ({
				...flatten(row),
				key: row.key
			}))
		};
	}
	globalThis.__siteJanitorExtract = extract;
})();
