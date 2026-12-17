import React from "react";
import { useLocation, Link } from "react-router-dom";
import { FiChevronRight, FiHome } from "react-icons/fi";

const PageHeader = ({ 
  title, 
  subtitle, 
  subTitle,
  icon: Icon, 
  actions, 
  stats = [],
  className = "",
  breadcrumbOverrides = {}
}) => {
  const location = useLocation();
  const pathnames = location.pathname.split('/').filter((x) => x);
  const displaySubtitle = subtitle || subTitle;

  return (
    <div className={`relative overflow-hidden rounded-2xl gradient-primary shadow-xl mb-8 ${className}`}>
      {/* Background decoration */}
      <div className="absolute inset-0 bg-grid-white/10 mask-[linear-gradient(0deg,transparent,black)]"></div>
      <div className="absolute -right-20 -top-20 w-64 h-64 bg-white/10 rounded-full blur-3xl pointer-events-none" />
      
      <div className="relative px-4 py-5 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
        <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-4 sm:gap-6 min-w-0">
          <div className="flex items-start gap-3 sm:gap-5 min-w-0 flex-1">
            {Icon && (
              <div className="w-11 h-11 sm:w-16 sm:h-16 bg-white/20 backdrop-blur-md rounded-xl sm:rounded-2xl flex items-center justify-center border border-white/30 shadow-lg shrink-0">
                {React.isValidElement(Icon) ? (
                  Icon
                ) : typeof Icon === 'function' ? (
                  <Icon className="text-white text-xl sm:text-3xl" />
                ) : null}
              </div>
            )}
            <div className="min-w-0 flex-1">
              {/* Breadcrumbs */}
              <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-white/70 text-[11px] sm:text-xs font-medium mb-2 sm:mb-3 uppercase tracking-wider min-w-0">
                <Link to="/admin-panel/home" className="hover:text-white transition-colors flex items-center gap-1 shrink-0">
                  <FiHome size={12} />
                  Home
                </Link>
                {pathnames.slice(1).map((name, index) => {
                  const routeTo = `/${pathnames.slice(0, index + 2).join('/')}`;
                  const isLast = index === pathnames.slice(1).length - 1;
                  const displayName = breadcrumbOverrides[name] || name.replace(/-/g, ' ');

                  return (
                    <React.Fragment key={name}>
                      <FiChevronRight size={12} className="text-white/40 shrink-0" />
                      {isLast ? (
                        <span className="text-white font-bold break-words">{displayName}</span>
                      ) : (
                        <Link to={routeTo} className="hover:text-white transition-colors break-words">
                          {displayName}
                        </Link>
                      )}
                    </React.Fragment>
                  );
                })}
              </nav>

              <h1 className="text-xl sm:text-3xl lg:text-4xl font-bold text-white tracking-tight mb-1.5 sm:mb-2 break-words [overflow-wrap:anywhere]">
                {title}
              </h1>
              {displaySubtitle && (
                <p className="text-white/80 text-sm sm:text-base lg:text-lg max-w-2xl font-medium break-words [overflow-wrap:anywhere]">
                  {displaySubtitle}
                </p>
              )}
            </div>
          </div>

          {/* Stats Grid */}
          {stats.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 w-full lg:w-auto">
              {stats.map((stat, idx) => (
                <div key={idx} className="bg-white/10 backdrop-blur-sm rounded-xl p-3 sm:p-4 border border-white/20 min-w-0">
                  <p className="text-white/70 text-[11px] sm:text-xs font-medium uppercase tracking-wider">{stat.label}</p>
                  <p className="text-white text-xl sm:text-2xl font-bold mt-1">{stat.value}</p>
                  {stat.description && (
                    <p className="text-white/50 text-[10px] mt-1 font-medium">{stat.description}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Actions */}
          {actions && (
            <div className="flex flex-wrap gap-2.5 sm:gap-3 items-center w-full lg:w-auto [&>*]:flex-wrap">
              {actions}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PageHeader;