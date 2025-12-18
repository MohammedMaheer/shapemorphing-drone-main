import React from 'react';

const DashboardCard = ({ title, icon: Icon, children, className = '', headerAction }) => {
  return (
    <div className={`bg-black/40 backdrop-blur-xl border border-purple-500/30 rounded-xl p-3 shadow-2xl flex flex-col ${className}`}>
      {(title || Icon) && (
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            {Icon && <Icon className="text-purple-400" size={16} />}
            {title}
          </h2>
          {headerAction}
        </div>
      )}
      <div className="flex-1">
        {children}
      </div>
    </div>
  );
};

export default DashboardCard;
