import { AlertCircle, LoaderCircle, RefreshCw, X } from 'lucide-react'

export function Button({
  children,
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}) {
  const variants = {
    primary: 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 focus-visible:ring-indigo-500',
    secondary: 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-indigo-500',
    danger: 'bg-rose-50 text-rose-700 hover:bg-rose-100 focus-visible:ring-rose-500',
    ghost: 'text-slate-600 hover:bg-slate-100 focus-visible:ring-indigo-500',
  }

  return (
    <button
      type={type}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}

export function Field({ label, className = '', ...props }) {
  return (
    <label className={`block ${className}`}>
      {label && <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>}
      <input
        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
        {...props}
      />
    </label>
  )
}

export function SelectField({ label, className = '', children, ...props }) {
  return (
    <label className={`block ${className}`}>
      {label && <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>}
      <select
        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
        {...props}
      >
        {children}
      </select>
    </label>
  )
}

export function TextAreaField({ label, className = '', ...props }) {
  return (
    <label className={`block ${className}`}>
      {label && <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>}
      <textarea
        className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
        {...props}
      />
    </label>
  )
}

export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && (
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">{eyebrow}</p>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function ErrorNotice({ message, onDismiss }) {
  if (!message) return null
  return (
    <div className="mb-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
      <AlertCircle size={18} className="mt-0.5 shrink-0" />
      <p className="flex-1">{message}</p>
      {onDismiss && (
        <button type="button" className="rounded p-0.5 text-rose-600 hover:bg-rose-100" onClick={onDismiss} aria-label="Dismiss error">
          <X size={16} />
        </button>
      )}
    </div>
  )
}

export function LoadingState({ label = 'Loading...' }) {
  return (
    <div className="flex min-h-48 items-center justify-center gap-3 text-sm font-medium text-slate-500">
      <LoaderCircle size={19} className="animate-spin text-indigo-600" />
      {label}
    </div>
  )
}

export function RetryState({ title, message, onRetry }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
      <h2 className="mb-3 font-semibold text-slate-900">{title}</h2>
      <ErrorNotice message={message} />
      <Button variant="secondary" onClick={onRetry}>
        <RefreshCw size={15} /> Try again
      </Button>
    </section>
  )
}

export function PaginationControls({
  currentPage,
  totalPages,
  totalItems,
  itemLabel = 'items',
  onPageChange,
}) {
  const displayedPages = Math.max(totalPages, 1)

  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 py-4" aria-label={`${itemLabel} pagination`}>
      <p className="text-sm text-slate-500" aria-live="polite">
        {totalItems} {itemLabel} · Page {currentPage} of {displayedPages}
      </p>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="min-h-9 px-3 py-1.5"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          aria-label={`Previous ${itemLabel} page`}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          className="min-h-9 px-3 py-1.5"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          aria-label={`Next ${itemLabel} page`}
        >
          Next
        </Button>
      </div>
    </nav>
  )
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 text-center">
      {Icon && <span className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><Icon size={22} /></span>}
      <h3 className="font-semibold text-slate-900">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm leading-6 text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Modal({ title, description, onClose, children, size = 'max-w-lg' }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-[2px]" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className={`my-auto w-full ${size} rounded-2xl bg-white p-5 shadow-2xl shadow-slate-950/20 sm:p-6`} role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id="modal-title" className="text-lg font-bold text-slate-900">{title}</h2>
            {description && <p className="mt-1 text-sm leading-5 text-slate-500">{description}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close dialog">
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

export function StatusBadge({ status }) {
  const styles = {
    todo: 'bg-slate-100 text-slate-600',
    'in-progress': 'bg-blue-50 text-blue-700',
    completed: 'bg-emerald-50 text-emerald-700',
    low: 'bg-slate-100 text-slate-600',
    medium: 'bg-amber-50 text-amber-700',
    high: 'bg-rose-50 text-rose-700',
  }
  const labels = {
    todo: 'To do',
    'in-progress': 'In progress',
    completed: 'Completed',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
  }
  const key = status || 'todo'
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${styles[key] || styles.todo}`}>
      {labels[key] || key}
    </span>
  )
}
