import { Link } from 'react-router';
import CardBox from 'src/components/shared/CardBox';
import supportImg from 'src/assets/images/dashboard/customer-support-img.png';

export interface BreadcrumbItem {
  title: string;
  to?: string;
}

interface BreadcrumbCompProps {
  title: string;
  subtitle?: string;
  items?: BreadcrumbItem[];
  action?: React.ReactNode;
}

// Exact match to TailwindAdmin BreadcrumbComp (video_1.mp4 00:26, 00:52, 01:02)
const BreadcrumbComp = ({ title, subtitle, items = [], action }: BreadcrumbCompProps) => {
  return (
    <CardBox className="mb-6 py-5 px-6 bg-lightsecondary/80 dark:bg-lightprimary border-none shadow-none rounded-xl relative overflow-hidden">
      <div className="grid grid-cols-12 items-center gap-4 relative z-10">
        <div className="col-span-12 md:col-span-9">
          <h1 className="font-display text-[22px] font-semibold text-foreground tracking-[-0.015em] leading-snug">
            {title}
          </h1>
          <ol
            className="flex items-center gap-2 text-[13px] text-muted-foreground mt-1.5"
            aria-label="Breadcrumb"
          >
            {items.map((item, index) => {
              const isLast = index === items.length - 1;
              return (
                <li key={item.title} className="flex items-center gap-2">
                  {item.to && !isLast ? (
                    <Link to={item.to} className="hover:text-primary transition-colors">
                      {item.title}
                    </Link>
                  ) : (
                    <span className={isLast ? 'font-medium text-foreground' : ''}>{item.title}</span>
                  )}
                  {!isLast && <span className="w-1.5 h-1.5 rounded-full bg-foreground/35" />}
                </li>
              );
            })}
          </ol>
          {subtitle && (
            <p className="text-[13px] text-muted-foreground mt-1.5 max-w-2xl">{subtitle}</p>
          )}
        </div>
        {action && (
          <div className="col-span-12 md:col-span-3 flex md:justify-end">{action}</div>
        )}
      </div>

      {!action && (
        <div className="hidden md:block absolute right-7 -bottom-3 pointer-events-none select-none">
          <img
            src={supportImg}
            alt=""
            aria-hidden="true"
            className="w-[155px] h-auto object-contain opacity-95"
          />
        </div>
      )}
    </CardBox>
  );
};

export default BreadcrumbComp;
