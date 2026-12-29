import React from 'react';
import { motion } from 'motion/react';
import { Lock } from 'lucide-react';
import type { Product } from '../types';
import { useCurrency } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';

export const ProductCard: React.FC<{ product: Product; onOpen: (p: Product) => void }> = ({
  product,
  onOpen,
}) => {
  const { formatUAH } = useCurrency();
  const { canViewPrices } = useAuth();

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="group cursor-pointer"
      onClick={() => onOpen(product)}
    >
      <div className="aspect-[3/4] overflow-hidden rounded-2xl bg-gray-50 relative flex items-center justify-center">
        <img
          src={product.images[0]}
          alt={product.name}
          className="max-w-full max-h-full object-contain group-hover:scale-105 transition-transform duration-500"
          referrerPolicy="no-referrer"
        />
        {!product.inStock && (
          <div className="absolute inset-0 bg-white/60 backdrop-blur-[2px] flex items-center justify-center">
            <span className="text-xs sm:text-sm font-bold uppercase tracking-widest text-gray-500 text-center px-2">
              Немає в наявності
            </span>
          </div>
        )}
      </div>

      <div className="mt-3.5 space-y-1.5">
        <p className="text-[10px] md:text-xs text-gray-400 uppercase tracking-widest font-bold">
          {product.category}
        </p>
        <div className="flex justify-between items-start gap-2">
          <h3 className="text-sm md:text-base font-bold text-gray-900 leading-tight">
            {product.name}
          </h3>
          {canViewPrices && typeof product.price === 'number' ? (
            <div className="text-right shrink-0">
              <div className="text-base md:text-lg text-black font-bold leading-none">
                ${product.price}
              </div>
              <div className="text-[10px] md:text-xs text-gray-400 font-medium mt-0.5">
                {formatUAH(product.price)}
              </div>
            </div>
          ) : (
            <div className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[10px] font-bold">
              <Lock className="w-3 h-3" />
              <span>Опт</span>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
};
