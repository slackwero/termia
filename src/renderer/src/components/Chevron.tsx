// La flecha de algo que se despliega: apunta a la derecha plegado y hacia abajo
// abierto. La usan el explorador y la vista GitLab.
export function Chevron({ open, size = 10 }: { open: boolean; size?: number }): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: open ? 'rotate(90deg)' : undefined }}
    >
      <path d="M9 5l7 7-7 7" />
    </svg>
  )
}
