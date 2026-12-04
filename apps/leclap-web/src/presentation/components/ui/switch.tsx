import * as React from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '@/lib/utils';

// An on/off switch. The checked track takes the same solid brand-600 as a ticked checkbox (a control reads
// as state, not brand: the gradient stays for brand moments), and the white thumb keeps 3:1 on it in both
// themes. The track is 44×24; the pseudo-element stretches the hit area to 44px tall without growing it.
// The thumb slides on the shared spring and simply jumps under reduced motion. It stays white rather than a
// surface token: the surfaces turn near-black in dark mode and would sink into the track. The focus ring is
// the full brand-500, offset from the track, for 3:1 non-text contrast.
const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={cn(
      'peer relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5',
      "before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-['']",
      'bg-foreground/20 transition-colors duration-200 ease-[var(--ease-smooth)] hover:bg-foreground/30',
      'data-[state=checked]:bg-brand-600 data-[state=checked]:hover:bg-brand-500',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
      'disabled:cursor-not-allowed disabled:opacity-45',
      'motion-reduce:transition-none',
      className
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb
      className={cn(
        'pointer-events-none block size-5 rounded-full bg-white shadow-sm ring-0',
        'translate-x-0 transition-transform duration-200 ease-[var(--ease-spring)] data-[state=checked]:translate-x-5',
        'motion-reduce:transition-none'
      )}
    />
  </SwitchPrimitive.Root>
));
Switch.displayName = SwitchPrimitive.Root.displayName;

export { Switch };
