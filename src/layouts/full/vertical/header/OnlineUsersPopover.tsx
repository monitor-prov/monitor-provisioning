import { Popover, PopoverContent, PopoverTrigger } from 'src/components/ui/popover';
import { Badge } from 'src/components/ui/badge';
import { useKawalData } from 'src/context/KawalDataContext';
import { useAuth } from 'src/context/AuthContext';
import { getUserAvatarImage } from 'src/lib/avatars';

const OnlineUsersPopover = () => {
  const { onlineUsers } = useKawalData();
  const { session } = useAuth();
  const selfId = session?.user?.id || '';

  const maxVisible = 4;
  const visible = onlineUsers.slice(0, maxVisible);
  const overflow = Math.max(0, onlineUsers.length - maxVisible);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Daftar user sedang login"
          title="User sedang login"
          className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full border border-border bg-card hover:border-primary/40 hover:bg-lightprimary/40 transition-all duration-200"
        >
          <div className="flex items-center -space-x-2">
            {visible.map((u) => {
              const avatarSrc = getUserAvatarImage({
                id: u.id,
                email: u.email,
                role: u.role,
                serviceArea: u.service_area,
              });
              const roleTxt =
                u.role === 'service_area' && u.service_area
                  ? u.service_area
                  : String(u.role || 'viewer').toUpperCase();
              const tip = `${u.full_name}${u.id === selfId ? ' (Anda)' : ''} • ${roleTxt}`;
              return (
                <span
                  key={u.id}
                  title={tip}
                  className="relative inline-block w-7 h-7 rounded-full ring-2 ring-card shrink-0 hover:z-10 hover:scale-110 transition-transform"
                >
                  <img
                    src={avatarSrc}
                    alt={u.full_name}
                    className="w-full h-full rounded-full object-cover"
                  />
                  <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-success ring-[1.5px] ring-card" />
                </span>
              );
            })}
            {overflow > 0 && (
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-full text-[10px] font-bold bg-lightprimary text-primary ring-2 ring-card shrink-0">
                +{overflow}
              </span>
            )}
          </div>
          <span className="text-[11.5px] font-bold text-foreground/80 tabular-nums">
            {onlineUsers.length}
          </span>
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" sideOffset={8} className="w-72 p-0 overflow-hidden rounded-xl border-border shadow-lg">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <span className="text-xs font-bold text-foreground">User Sedang Login</span>
          <Badge variant="lightSuccess" className="text-[10px] tabular-nums">
            {onlineUsers.length} Online
          </Badge>
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-border">
          {onlineUsers.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">
              Belum ada user online
            </div>
          ) : (
            onlineUsers.map((u) => {
              const avatarSrc = getUserAvatarImage({
                id: u.id,
                email: u.email,
                role: u.role,
                serviceArea: u.service_area,
              });
              const isSelf = u.id === selfId;
              const roleTxt =
                u.role === 'service_area' && u.service_area
                  ? u.service_area
                  : String(u.role || 'viewer').toUpperCase();
              return (
                <div key={u.id} className="px-4 py-2.5 flex items-center gap-3 hover:bg-muted/60">
                  <span className="relative inline-block w-9 h-9 rounded-full shrink-0">
                    <img
                      src={avatarSrc}
                      alt={u.full_name}
                      className="w-full h-full rounded-full object-cover"
                    />
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-success ring-2 ring-popover" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-foreground truncate flex items-center gap-1.5">
                      <span className="truncate">{u.full_name}</span>
                      {isSelf && (
                        <span className="px-1.5 py-0.5 rounded bg-lightprimary text-primary text-[9px] font-bold shrink-0">
                          Anda
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] text-muted-foreground truncate">
                      {roleTxt} • {u.email}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default OnlineUsersPopover;
