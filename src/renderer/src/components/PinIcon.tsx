// El alfiler de una consola fijada, en la pestaña y en la vista Consolas.
export function PinIcon(): React.JSX.Element {
  return (
    <svg
      className="pin-icon"
      data-testid="pin"
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label="Fijada"
    >
      <path d="M9 4h6l-1 6 3 3v2H7v-2l3-3z" />
      <path d="M12 15v6" />
    </svg>
  )
}
