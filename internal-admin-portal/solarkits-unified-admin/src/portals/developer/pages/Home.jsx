import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { LayoutGrid, Layers, Warehouse, Mail, MessageSquare, Settings } from "lucide-react";

const DEV_SECTIONS = [
  {
    title: "User Panels",
    description: "Manage panel access, roles, and SaaS product mappings.",
    to: "/developer-panel/user-panels",
    icon: LayoutGrid,
  },
  {
    title: "Modules",
    description: "Configure system modules, permissions, and unique IDs.",
    to: "/developer-panel/modules",
    icon: Layers,
  },
  {
    title: "Warehouse Modules",
    description: "Manage warehouse management panel modules and permissions.",
    to: "/developer-panel/warehouse-modules",
    icon: Warehouse,
  },
  {
    title: "Email Dispatchers",
    description: "Configure and monitor transactional & campaign email dispatchers.",
    to: "/developer-panel/email-dispatchers",
    icon: Mail,
  },
  {
    title: "WhatsApp Settings",
    description: "Manage WhatsApp business accounts and messaging configuration.",
    to: "/developer-panel/whatsapp-settings",
    icon: MessageSquare,
  },
  {
    title: "Account Settings",
    description: "Manage developer account preferences and security.",
    to: "/developer-panel/account-settings",
    icon: Settings,
  },
];

export default function Home() {
  const { user } = useSelector((state) => state.user_slice || {});

  return (
    <div className="space-y-6">
      <div className="bg-surface border border-border rounded-2xl p-6 shadow-sm">
        <h1 className="text-xl font-bold text-text-primary">
          Developer Panel{user?.name ? ` — ${user.name}` : ""}
        </h1>
        <p className="text-sm text-text-secondary mt-1">
          Manage platform panels, modules, email dispatchers, and WhatsApp integrations.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {DEV_SECTIONS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className="group bg-surface border border-border rounded-2xl p-5 hover:border-primary/50 hover:shadow-md transition-all flex items-start gap-4"
            >
              <div className="p-2.5 rounded-xl bg-primary/10 text-primary group-hover:bg-primary group-hover:text-white transition-colors">
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-text-primary group-hover:text-primary transition-colors">
                  {item.title}
                </h2>
                <p className="text-xs text-text-secondary mt-1">{item.description}</p>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
