import { isValidElement, memo, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import { CheckIcon, CopyIcon } from '@primer/octicons-react'

const PLUGINS = [remarkGfm, remarkBreaks]

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  let lang = ''
  if (isValidElement<{ className?: string }>(children) && typeof children.props.className === 'string') {
    const m = children.props.className.match(/language-([\w.+-]+)/)
    if (m) lang = m[1]
  }
  const copy = async () => {
    const raw = textOf(children).replace(/\n$/, '')
    try {
      await navigator.clipboard.writeText(raw)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* ignore clipboard errors in restricted contexts */
    }
  }
  return (
    <div className="md-pre">
      <div className="md-pre-head">
        <span>{lang || 'text'}</span>
        <button type="button" className="md-copy" onClick={() => void copy()} aria-label="คัดลอกโค้ด">
          {copied ? <><CheckIcon size={12} /> คัดลอกแล้ว</> : <><CopyIcon size={12} /> คัดลอก</>}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}

const COMPONENTS: Components = {
  a: ({ node: _node, href, children, ...props }) =>
    href ? (
      <a {...props} href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  table: ({ node: _node, children, ...props }) => (
    <div className="md-table">
      <table {...props}>{children}</table>
    </div>
  ),
}

/** GitHub-flavored Markdown renderer for chat messages (headings, lists, tables, code blocks, links, blockquotes). */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={PLUGINS} components={COMPONENTS}>
        {text}
      </ReactMarkdown>
    </div>
  )
})
