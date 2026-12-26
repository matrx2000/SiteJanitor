/** The SiteJanitor icon. The drawing is public/icon/icon.svg. */
export function Logo({ size = 22 }: { size?: number }) {
  return <img className="logo" src="/icon/icon.svg" width={size} height={size} alt="" />;
}
