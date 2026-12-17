import { SupabaseConfigurationError } from '../lib/supabase.ts'

export interface AppErrorInfo {
  code: string
  message: string
  isConfigurationError: boolean
  isNetworkError: boolean
}

export function getFriendlyAuthError(error: unknown, action?: 'register'): string {
  if (error instanceof SupabaseConfigurationError) return error.message

  const authError =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown; message?: unknown })
      : undefined
  const code = typeof authError?.code === 'string' ? authError.code.toLowerCase() : ''
  const message =
    typeof authError?.message === 'string' ? authError.message.toLowerCase() : ''

  if (
    code === 'email_exists' ||
    code === 'user_already_exists' ||
    (action === 'register' && message.includes('already registered'))
  ) {
    return 'An account with this email already exists. Sign in or reset your password.'
  }
  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
    return 'The email or password is incorrect. Check your details and try again.'
  }
  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'Verify your email using the link we sent before signing in.'
  }
  if (code === 'weak_password' || message.includes('password should be')) {
    return 'Choose a stronger password that meets the password requirements.'
  }
  if (code === 'otp_expired' || code === 'access_denied') {
    return 'This link has expired or was already used. Request a new password reset link.'
  }
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') {
    return 'Too many attempts. Wait a little while before trying again.'
  }
  if (message.includes('failed to fetch') || message.includes('network')) {
    return 'We could not reach the authentication service. Check your connection and try again.'
  }
  if (
    error instanceof Error &&
    (error.message.startsWith('Your account profile') ||
      error.message.startsWith('Invalid input'))
  ) {
    return error.message
  }

  return 'We could not complete that request. Check your details and try again.'
}

export function getFriendlyWorkflowError(error: unknown): string {
  const workflowError =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown; message?: unknown })
      : undefined
  const code = typeof workflowError?.code === 'string' ? workflowError.code : ''
  const message = typeof workflowError?.message === 'string' ? workflowError.message : ''

  if (code === '42501') return 'Your account is not authorized for this workflow action.'
  if (code === 'P0002')
    return 'The complaint or task no longer exists. Refresh and try again.'
  if (
    code === '23505' &&
    (message.toLowerCase().includes('employee_number') ||
      message.toLowerCase().includes('employee number') ||
      message.includes('workers_employee_number_lower_unique'))
  ) {
    return 'That employee number is already assigned. Choose a unique number.'
  }
  if (code === '23505' && message.includes('profile already has a worker record')) {
    return 'This account already has a worker record. Refresh the worker list.'
  }
  if (code === '23505') {
    return 'An active assignment or collection record already exists. Refresh before retrying.'
  }
  if (code === '23503') {
    return 'The required private evidence is missing. Upload the evidence and retry.'
  }
  if (['22023', '55000'].includes(code) && message) return message

  if (error instanceof Error && error.name === 'ZodError') {
    return 'Check the entered values and try again.'
  }
  if (
    error instanceof Error &&
    (error.message.startsWith('Your worker account') ||
      error.message.startsWith('Your complaint') ||
      error.message.startsWith('Enter a valid') ||
      error.message.startsWith('Evidence must') ||
      error.message.startsWith('Each evidence') ||
      error.message.startsWith('A rejection reason') ||
      error.message.startsWith('An after-collection') ||
      error.message.startsWith('The end date'))
  ) {
    return error.message
  }
  return getFriendlyAuthError(error)
}

export function normalizeAppError(error: unknown, fallback?: string): string {
  const friendly = getFriendlyWorkflowError(error)
  if (
    friendly ===
      'We could not complete that request. Check your details and try again.' &&
    error instanceof Error &&
    error.message.trim().length > 0 &&
    error.message.length < 220
  ) {
    return error.message
  }
  return friendly || fallback || 'An unexpected error occurred.'
}

export function describeAppError(error: unknown): AppErrorInfo {
  const raw =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown; message?: unknown })
      : undefined
  const code = typeof raw?.code === 'string' ? raw.code : 'unknown'
  const rawMessage = typeof raw?.message === 'string' ? raw.message.toLowerCase() : ''

  return {
    code,
    message: normalizeAppError(error),
    isConfigurationError: error instanceof SupabaseConfigurationError,
    isNetworkError:
      rawMessage.includes('failed to fetch') || rawMessage.includes('network'),
  }
}
