export default function Loading() {
  return (
    <div className="sl-page profile-page" aria-label="Loading profile" aria-busy="true">
      <div className="profile-card h-[460px] animate-pulse motion-reduce:animate-none" />
      <div className="profile-columns">
        <div className="profile-main">
          <div className="profile-card h-[76px] animate-pulse motion-reduce:animate-none" />
          <div className="profile-card h-56 animate-pulse motion-reduce:animate-none" />
          <div className="profile-card h-56 animate-pulse motion-reduce:animate-none" />
        </div>
        <div className="profile-card h-48 animate-pulse motion-reduce:animate-none" />
      </div>
    </div>
  )
}
