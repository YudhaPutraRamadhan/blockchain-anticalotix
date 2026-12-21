const { ethers } = require('ethers');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const rpcUrl = process.env.CMU_RPC_URL;
  const chainId = Number(process.env.CMU_CHAIN_ID);
  const privateKey = process.env.PRIVATE_KEY;

  if (!rpcUrl || !chainId || !privateKey) {
    throw new Error('CMU_RPC_URL / CMU_CHAIN_ID / PRIVATE_KEY tidak tersedia. Jalankan lewat `cmu deploy`.');
  }

  const provider = new ethers.JsonRpcProvider(rpcUrl, chainId, {
    cacheTimeout: -1,
    staticNetwork: true,
  });
  const wallet = new ethers.Wallet(privateKey, provider);

  const artifactPath = path.resolve('artifacts', 'EventTicketNFT.json');
  const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
  const factory = new ethers.ContractFactory(artifact.abi, artifact.evm.bytecode.object, wallet);

  console.log('Network  :', rpcUrl, `(chainId ${chainId})`);
  console.log('Deployer :', wallet.address);
  console.log('Deploying EventTicketNFT...');

  const contract = await factory.deploy();
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  console.log('EventTicketNFT deployed to:', address);
  console.log('Salin alamat contract di atas ke CONTRACT_ADDRESS pada file .env lokal.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
