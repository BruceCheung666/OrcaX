import { cn } from '@/lib/class-names'
function diffLineClass(line: string): string {
  if (line.startsWith('@@') || line.startsWith('=== ')) {
    return 'bg-muted/60 text-muted-foreground'
  }
  if (line.startsWith('+')) {
    return 'bg-(--diff-added-background) text-(--diff-added)'
  }
  if (line.startsWith('-')) {
    return 'bg-(--diff-removed-background) text-(--diff-removed)'
  }
  return 'text-muted-foreground'
}

export function DiffLines({ text }: { text: string }) {
  return (
    <pre className="select-text font-mono text-2xs leading-4 whitespace-pre-wrap break-all">
      {text.split('\n').map((line, idx) => (
        <div key={idx} className={cn('px-2.5', diffLineClass(line))}>
          {line || ' '}
        </div>
      ))}
    </pre>
  )
}
