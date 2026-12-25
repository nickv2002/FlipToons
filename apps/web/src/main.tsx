import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './style.css'
import './landing.css'
import './log.css'
import './animations.css'

const root = document.getElementById('root')
if (!root) throw new Error('main.tsx: #root element not found')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
