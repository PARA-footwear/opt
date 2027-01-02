import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { parseCustomSizeInput } from '../lib/sizes';

interface CustomSizeAdderProps {
  onAdd: (sizes: string[]) => void;
  compact?: boolean;
}

export const CustomSizeAdder: React.FC<CustomSizeAdderProps> = ({ onAdd, compact = false }) => {
  const [value, setValue] = useState('');

  const handleAdd = () => {
    const parsed = parseCustomSizeInput(value);
    if (parsed.length === 0) {
      toast.error('Введіть розмір (напр. 38) або діапазон (напр. 32-37)');
      return;
    }
    onAdd(parsed);
    setValue('');
  };

  return (
    <div className="flex items-center gap-1.5 mt-1.5">
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            handleAdd();
          }
        }}
        placeholder="Свій розмір: 38 або 32-37"
        className={
          compact
            ? 'flex-1 min-w-0 px-2 py-1 rounded-md border border-gray-200 focus:border-black outline-none text-[11px] bg-white'
            : 'flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-gray-200 focus:border-black outline-none text-xs bg-white'
        }
      />
      <button
        type="button"
        onClick={handleAdd}
        className={
          compact
            ? 'inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-100 hover:bg-zinc-900 hover:text-white text-zinc-800 text-[11px] font-bold transition-colors shrink-0'
            : 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-900 hover:text-white text-zinc-800 text-xs font-bold transition-colors shrink-0'
        }
      >
        <Plus className="w-3 h-3" />
        <span>Додати</span>
      </button>
    </div>
  );
};
