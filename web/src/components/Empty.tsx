import openBox from '@/assets/brand/open-box.svg'
import addItem from '@/assets/brand/add-item.svg'
import search from '@/assets/brand/search.svg'
import saved from '@/assets/brand/saved.svg'
import putAway from '@/assets/brand/put-away.svg'

const icons = { openBox, addItem, search, saved, putAway }

export function Empty({ icon, text, className = '' }: { icon: keyof typeof icons; text: string; className?: string }) {
  return (
    <p className={`flex items-center gap-3 text-[12px] text-muted-foreground ${className}`}>
      <img src={icons[icon]} alt="" className="size-8 shrink-0" />
      {text}
    </p>
  )
}
