import React from 'react'
import { useEditor, EditorContent, type Editor } from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'
import { Markdown } from 'tiptap-markdown'

export const NOTE_EDITOR_EXTENSIONS = [
  StarterKit,
  Markdown.configure({ html: false, transformPastedText: true, transformCopiedText: true }),
]

// ─── Toolbar ──────────────────────────────────────────────────────────────────

function ToolbarBtn({
  onClick,
  active,
  title,
  children,
}: {
  onClick: () => void
  active?: boolean
  title: string
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => {
        e.preventDefault() // keeps editor focused
        onClick()
      }}
      className={`px-1.5 py-0.5 text-xs leading-tight border transition-none ${
        active
          ? 'bg-gray-600 border-gray-500 text-white'
          : 'bg-transparent border-transparent text-gray-400 hover:text-gray-200 hover:border-gray-600'
      }`}
    >
      {children}
    </button>
  )
}

export function NoteToolbar({ editor }: { editor: Editor }) {
  return (
    <div className="flex items-center gap-0.5 px-1.5 py-1 border-b border-gray-700 bg-gray-900 flex-wrap">
      <ToolbarBtn
        onClick={() => editor.chain().focus().toggleBold().run()}
        active={editor.isActive('bold')}
        title="Bold"
      >
        <strong>B</strong>
      </ToolbarBtn>
      <ToolbarBtn
        onClick={() => editor.chain().focus().toggleItalic().run()}
        active={editor.isActive('italic')}
        title="Italic"
      >
        <em>I</em>
      </ToolbarBtn>
      <ToolbarBtn
        onClick={() => editor.chain().focus().toggleCode().run()}
        active={editor.isActive('code')}
        title="Inline code"
      >
        {'`·`'}
      </ToolbarBtn>
      <span className="w-px h-3.5 bg-gray-700 mx-0.5 flex-shrink-0" />
      <ToolbarBtn
        onClick={() => editor.chain().focus().toggleCodeBlock().run()}
        active={editor.isActive('codeBlock')}
        title="Code block"
      >
        {'```'}
      </ToolbarBtn>
      <ToolbarBtn
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        active={editor.isActive('bulletList')}
        title="Bullet list"
      >
        •—
      </ToolbarBtn>
      <ToolbarBtn
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        active={editor.isActive('orderedList')}
        title="Ordered list"
      >
        1—
      </ToolbarBtn>
      <span className="w-px h-3.5 bg-gray-700 mx-0.5 flex-shrink-0" />
      <ToolbarBtn
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        active={editor.isActive('heading', { level: 2 })}
        title="Heading 2"
      >
        H2
      </ToolbarBtn>
      <ToolbarBtn
        onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        active={editor.isActive('heading', { level: 3 })}
        title="Heading 3"
      >
        H3
      </ToolbarBtn>
    </div>
  )
}

// ─── Form editor (controlled, used in ResourceForm) ───────────────────────────

interface NoteEditorProps {
  content: string
  onChange: (md: string) => void
  autoFocus?: boolean
}

export function NoteEditor({ content, onChange, autoFocus = false }: NoteEditorProps) {
  const editor = useEditor({
    extensions: NOTE_EDITOR_EXTENSIONS,
    content: content || '',
    autofocus: autoFocus,
    onUpdate({ editor }) {
      onChange(editor.storage.markdown.getMarkdown())
    },
  })

  if (!editor) return null

  return (
    <div className="border border-gray-600">
      <NoteToolbar editor={editor} />
      <div className="note-editor note-editor-form">
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}
