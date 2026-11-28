const { withXcodeProject } = require('@expo/config-plugins');

const withDisableUserScriptSandboxing = (config) => {
  return withXcodeProject(config, (projectConfig) => {
    const xcodeProject = projectConfig.modResults;
    const configurations = xcodeProject.pbxXCBuildConfigurationSection();
    for (const key in configurations) {
      if (typeof configurations[key].buildSettings !== 'undefined') {
        configurations[key].buildSettings['ENABLE_USER_SCRIPT_SANDBOXING'] = 'NO';
      }
    }
    return projectConfig;
  });
};

module.exports = withDisableUserScriptSandboxing;
