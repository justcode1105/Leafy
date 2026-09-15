export default function OnboardingScreen({ setUserName, setCurrentScreen }) {
  const handleStart = (e) => {
    e.preventDefault();
    const name = e.target.name.value;
    if (name.trim()) {
      localStorage.setItem('leafy_username', name); // Cache for future visits
      setUserName(name);
      setCurrentScreen('main');
    }
  };

  return (
    <div className="onboarding">
      <h2>Welcome to Leafy!</h2>
      <p>What should we call you?</p>
      <form onSubmit={handleStart}>
        <input type="text" name="name" placeholder="Enter your name" required />
        <button type="submit">Start Exploring</button>
      </form>
    </div>
  );
}