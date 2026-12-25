export interface Preset {
  id: string;
  label: string;
  selector: string;
  icon: 'link' | 'image' | 'heading' | 'text' | 'list' | 'table';
}

/** The one-click "grab all …" buttons. */
export const PRESETS: Preset[] = [
  { id: 'links', label: 'Links', selector: 'a[href]', icon: 'link' },
  { id: 'images', label: 'Images', selector: 'img', icon: 'image' },
  { id: 'headings', label: 'Headings', selector: 'h1, h2, h3, h4, h5, h6', icon: 'heading' },
  { id: 'paragraphs', label: 'Paragraphs', selector: 'p', icon: 'text' },
  { id: 'list-items', label: 'List items', selector: 'li', icon: 'list' },
  { id: 'table-rows', label: 'Table rows', selector: 'tr', icon: 'table' },
];
