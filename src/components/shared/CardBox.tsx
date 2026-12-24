import React from 'react';
import { Card } from '../ui/card';
import { cn } from 'src/lib/utils';

interface CardBoxProps {
  children: React.ReactNode;
  className?: string;
}

const CardBox: React.FC<CardBoxProps> = ({ children, className }) => {
  return (
    <Card
      className={cn(
        'card no-inset no-ring bg-card border border-border rounded-xl shadow-[0_1px_4px_rgba(133,146,173,0.12)] dark:shadow-none w-full gap-0',
        className,
      )}
    >
      {children}
    </Card>
  );
};

export default CardBox;
