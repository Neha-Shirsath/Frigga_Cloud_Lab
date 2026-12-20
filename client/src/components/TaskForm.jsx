import { useRef, useState } from 'react'
import { Button, ErrorNotice, Field, SelectField, TextAreaField } from './ui'
import { getErrorMessage } from '../utils/data'

function localDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

export default function TaskForm({ task, onSubmit, onCancel }) {
  const [values, setValues] = useState({
    title: task?.title || '',
    description: task?.description || '',
    status: task?.status || 'todo',
    priority: task?.priority || 'medium',
    dueDate: localDateTime(task?.dueDate),
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submittingRef = useRef(false)

  function update(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
  }

  async function submit(event) {
    event.preventDefault()
    if (submittingRef.current) return
    if (!values.title.trim()) {
      setError('Task title is required.')
      return
    }

    submittingRef.current = true
    setSaving(true)
    setError('')
    try {
      await onSubmit({
        title: values.title.trim(),
        description: values.description.trim(),
        status: values.status,
        priority: values.priority,
        dueDate: values.dueDate ? new Date(values.dueDate).toISOString() : null,
      })
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not save this task.'))
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <ErrorNotice message={error} />
      <Field label="Task title" value={values.title} onChange={(event) => update('title', event.target.value)} placeholder="e.g. Prepare project kickoff" maxLength={200} required autoFocus />
      <TextAreaField label="Description" value={values.description} onChange={(event) => update('description', event.target.value)} placeholder="Add context or details..." rows={3} maxLength={5000} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Status" value={values.status} onChange={(event) => update('status', event.target.value)}>
          <option value="todo">To do</option>
          <option value="in-progress">In progress</option>
          <option value="completed">Completed</option>
        </SelectField>
        <SelectField label="Priority" value={values.priority} onChange={(event) => update('priority', event.target.value)}>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </SelectField>
      </div>
      <Field label="Due date" type="datetime-local" value={values.dueDate} onChange={(event) => update('dueDate', event.target.value)} />
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Saving...' : task ? 'Save changes' : 'Create task'}</Button>
      </div>
    </form>
  )
}
