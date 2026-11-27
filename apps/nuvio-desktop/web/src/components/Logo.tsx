// The Lumora mark in the theme's colours: white play button on dark surfaces, dark play button on
// light ones (both images are in web/public; CSS shows the one that matches the theme).

export function Logo({ className, size }: { className?: string; size?: number }) {
  const s = size ? { width: size, height: size } : undefined;
  return (
    <>
      <img className={`logo-dark ${className ?? ""}`} src="./nuvio-astra-128.png" alt="" draggable={false} style={s} />
      <img className={`logo-light ${className ?? ""}`} src="./lumora-light.png" alt="" draggable={false} style={s} />
    </>
  );
}
