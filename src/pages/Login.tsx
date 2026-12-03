import { motion } from 'framer-motion'
import { TrendingUp } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button, Field, ease } from '../components/ui'
import { api } from '../lib/api'

export default function Login({ onLogin }: { onLogin: (email: string) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onLogin(await api.login(email.trim(), password))
    } catch (err) {
      const status = (err as { status?: number }).status
      setError(status === 401 ? 'E-mail ou senha incorretos.' : 'Servidor indisponível. Tente de novo em instantes.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <motion.form
        className="login-card"
        onSubmit={submit}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease }}
      >
        <div className="brand login-brand">
          <span className="brand-mark" aria-hidden>
            <TrendingUp size={18} />
          </span>
          <span className="brand-name">gestaofinanceirarz</span>
        </div>
        <h1>Entrar</h1>
        <p className="muted">Seu CRM e suas finanças em um só lugar.</p>

        <Field label="E-mail">
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@email.com"
          />
        </Field>
        <Field label="Senha">
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            aria-describedby={error ? 'login-error' : undefined}
          />
        </Field>
        {error && (
          <p id="login-error" className="form-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </Button>
      </motion.form>
    </div>
  )
}
